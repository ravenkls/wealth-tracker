import { randomUUID } from "node:crypto";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { InputError } from "../application/snapshot-service";
import { accessGrantEntity, recordEntity } from "../storage/entities";
import { hash, token } from "./tokens";

export type AccessScope = "read" | "write";
export interface StoredAccessToken {
  id: string;
  name: string;
  scope: AccessScope;
  tokenHash: string;
  createdAt: string;
}
export interface AccessGrant {
  tokenHash: string;
  userId: string;
  scope: AccessScope;
  lastUsedAt?: string | undefined;
}
// A token is two items: a grant keyed by its hash, which is what authenticates a request,
// and a record under its owner, which is what the owner lists and revokes.
export interface AccessTokenStore {
  list(userId: string): Promise<StoredAccessToken[]>;
  save(userId: string, record: StoredAccessToken): Promise<void>;
  remove(userId: string, record: StoredAccessToken): Promise<void>;
  grant(tokenHash: string): Promise<AccessGrant | null>;
  touch(tokenHash: string, at: string): Promise<void>;
}
export class DynamoAccessTokenStore implements AccessTokenStore {
  private readonly records: ReturnType<typeof recordEntity<StoredAccessToken>>;
  private readonly grants: ReturnType<typeof accessGrantEntity>;
  constructor(client: DynamoDBDocumentClient, table: string) {
    this.records = recordEntity<StoredAccessToken>("accessToken", client, table);
    this.grants = accessGrantEntity(client, table);
  }
  async list(userId: string) {
    return (
      await this.records.query.primary({ owner: userId }).go({ consistent: true, pages: "all" })
    ).data.map((record) => record.data);
  }
  async save(userId: string, record: StoredAccessToken) {
    // The record is written first so a token that authenticates is always one its owner can revoke.
    await this.records
      .create({
        owner: userId,
        id: record.id,
        version: 1,
        data: record,
        createdAt: record.createdAt,
        updatedAt: record.createdAt,
      })
      .go();
    await this.grants.create({ tokenHash: record.tokenHash, userId, scope: record.scope }).go();
  }
  async remove(userId: string, record: StoredAccessToken) {
    // The grant goes first: once it is gone the token is dead even if the second delete fails.
    await this.grants.delete({ tokenHash: record.tokenHash }).go();
    await this.records.delete({ owner: userId, id: record.id }).go();
  }
  async grant(tokenHash: string) {
    return (await this.grants.get({ tokenHash }).go({ consistent: true })).data;
  }
  async touch(tokenHash: string, at: string) {
    // Patch only updates an existing item, so a concurrent revoke is never undone.
    await this.grants.patch({ tokenHash }).set({ lastUsedAt: at }).go();
  }
}

const tokenPattern = /^wealth_[A-Za-z0-9_-]{43}$/;
const maximumTokens = 10;
const touchIntervalMs = 60 * 60 * 1000;
export class AccessTokenService {
  constructor(
    private readonly store: AccessTokenStore,
    private readonly now: () => Date = () => new Date(),
  ) {}
  async list(userId: string) {
    const records = await this.store.list(userId);
    const grants = await Promise.all(records.map((record) => this.store.grant(record.tokenHash)));
    return records
      .map(({ id, name, scope, createdAt }, index) => ({
        id,
        name,
        scope,
        createdAt,
        lastUsedAt: grants[index]?.lastUsedAt ?? null,
      }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async create(userId: string, input: { name: string; scope: AccessScope }) {
    if ((await this.store.list(userId)).length >= maximumTokens)
      throw new InputError(`Up to ${maximumTokens} access tokens can be active. Revoke one first.`);
    const secret = `wealth_${token()}`;
    const record: StoredAccessToken = {
      id: randomUUID(),
      name: input.name,
      scope: input.scope,
      tokenHash: hash(secret),
      createdAt: this.now().toISOString(),
    };
    await this.store.save(userId, record);
    // The secret is returned once and never stored.
    return {
      id: record.id,
      name: record.name,
      scope: record.scope,
      createdAt: record.createdAt,
      token: secret,
    };
  }
  async revoke(userId: string, id: string) {
    const record = (await this.store.list(userId)).find((item) => item.id === id);
    if (!record) throw new InputError("Access token not found.");
    await this.store.remove(userId, record);
  }
  async authenticate(secret: string | undefined) {
    if (!secret || !tokenPattern.test(secret)) return null;
    const tokenHash = hash(secret);
    const grant = await this.store.grant(tokenHash);
    if (!grant) return null;
    const now = this.now();
    if (!grant.lastUsedAt || now.getTime() - Date.parse(grant.lastUsedAt) > touchIntervalMs)
      await this.store.touch(tokenHash, now.toISOString()).catch(() => {});
    return { userId: grant.userId, scope: grant.scope };
  }
}
