import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  SvgIcon,
  Box,
  Button,
  IconButton,
  MenuItem,
  Pagination,
  Skeleton,
  Typography,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
  useMediaQuery,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useTable,
  tableFeatures,
  columnVisibilityFeature,
  columnOrderingFeature,
  columnGroupingFeature,
  rowExpandingFeature,
  rowSortingFeature,
  createGroupedRowModel,
  createExpandedRowModel,
  createSortedRowModel,
  functionalUpdate,
} from "@tanstack/react-table";
import type { ExpandedState } from "@tanstack/react-table";
import type { TablePreferences } from "@wealth/domain";
import type { AppData } from "../../lib/data";
import { api } from "../../lib/api";
import { useTableSave } from "./useTableSave";
import { Icon } from "../Icon";

const features = tableFeatures({
  columnVisibilityFeature,
  columnOrderingFeature,
  columnGroupingFeature,
  rowExpandingFeature,
  rowSortingFeature,
  groupedRowModel: createGroupedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  sortedRowModel: createSortedRowModel(),
});
export interface DataColumn<T> {
  id: string;
  label: string;
  value: (row: T) => string | number | null;
  render?: (row: T) => ReactNode;
  aggregate?: (rows: T[]) => ReactNode;
  align?: "left" | "right";
  groupable?: boolean;
  sortable?: boolean;
  minWidth?: number;
  /**
   * Where the column goes when a phone shows each row as a card. Unset, the first column is
   * the title, the first right-aligned one the headline value, other right-aligned ones are
   * stats, plain text joins a summary line and rendered controls become labelled fields.
   */
  mobile?: "title" | "value" | "stat" | "meta" | "field" | "action" | "hidden";
}
type TableId =
  | "accounts"
  | "history"
  | "expenses"
  | "allocations"
  | "connections"
  | "analysis"
  | "merchants"
  | "recurring";
const empty: TablePreferences = { columnOrder: [], rowOrder: [], grouping: [], sorting: [] };
export function DataTable<T extends object>({
  id,
  label,
  rows,
  columns,
  rowId,
  data,
  reorder = false,
  disabled = false,
  defaultGrouping = empty.grouping,
  pagination,
  loading = false,
}: {
  readonly id: TableId;
  readonly label: string;
  readonly rows: T[];
  readonly columns: DataColumn<T>[];
  readonly rowId: (row: T) => string;
  readonly data: AppData;
  readonly reorder?: boolean;
  readonly disabled?: boolean;
  readonly defaultGrouping?: string[];
  readonly loading?: boolean;
  readonly pagination?: {
    pageIndex: number;
    resetKey?: string;
    hasNext: boolean;
    loading: boolean;
    onNext: () => void;
    knownPageCount: number;
    onPage: (pageIndex: number) => void;
  };
}) {
  const cards = useMediaQuery(useTheme().breakpoints.down("sm")) && !pagination;
  const scrollArea = useRef<HTMLElement | null>(null);
  const pageIndex = pagination?.pageIndex;
  const resetKey = pagination?.resetKey;
  useEffect(() => {
    if (scrollArea.current && pageIndex !== undefined) scrollArea.current.scrollTop = 0;
  }, [pageIndex, resetKey]);
  const remote = data.preferences.find((item) => item.id === id);
  const [local, setLocal] = useState<{ version: number; preferences: TablePreferences } | null>(
    null,
  );
  const saved = local && local.version >= (remote?.version ?? 0) ? local : remote;
  const persisted = saved?.preferences ?? { ...empty, grouping: defaultGrouping };
  const preferences = pagination
    ? { ...persisted, grouping: [], sorting: [], rowOrder: [] }
    : persisted;
  const groupingKey = JSON.stringify(preferences.grouping);
  const [expansion, setExpansion] = useState<{ key: string; value: ExpandedState }>({
    key: groupingKey,
    value: true,
  });
  if (expansion.key !== groupingKey) setExpansion({ key: groupingKey, value: true });
  const expanded = expansion.key === groupingKey ? expansion.value : true;
  const persistence = useTableSave();
  const locked = disabled || loading || persistence.disabled;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function update(patch: Partial<TablePreferences>) {
    if (locked) return;
    const next = { ...preferences, ...patch };
    void persistence
      .save(async () => {
        const result = await api.preferences.save.mutate({
          id,
          expectedVersion: saved?.version ?? 0,
          preferences: next,
        });
        setLocal({ version: result.version, preferences: result.data });
      })
      .catch(() => {});
  }
  const ordered = useMemo(() => {
    const ranks = new Map(preferences.rowOrder.map((key, index) => [key, index]));
    return [...rows].sort(
      (a, b) => (ranks.get(rowId(a)) ?? Infinity) - (ranks.get(rowId(b)) ?? Infinity),
    );
  }, [rows, preferences.rowOrder, rowId]);
  const definitions = useMemo(
    () =>
      columns.map((column) => ({
        id: column.id,
        accessorFn: column.value,
        header: column.label,
        enableGrouping: !!column.groupable,
        enableSorting: column.sortable !== false,
      })),
    [columns],
  );
  const table = useTable({
    features,
    data: ordered,
    columns: definitions,
    getRowId: rowId,
    state: {
      columnOrder: preferences.columnOrder,
      grouping: preferences.grouping,
      sorting: preferences.sorting,
      expanded,
    },
    onExpandedChange: (updater) =>
      setExpansion({ key: groupingKey, value: functionalUpdate(updater, expanded) }),
    onColumnOrderChange: (updater) =>
      update({ columnOrder: functionalUpdate(updater, preferences.columnOrder) }),
    onGroupingChange: (updater) =>
      update({ grouping: functionalUpdate(updater, preferences.grouping), sorting: [] }),
    onSortingChange: (updater) =>
      update({ sorting: functionalUpdate(updater, preferences.sorting) }),
    groupedColumnMode: false,
    autoResetExpanded: false,
  });
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const columnIds = headers.map((header) => header.column.id);
  const canMoveRows =
    reorder && !preferences.grouping.length && !preferences.sorting.length && !locked;
  return (
    // The table sits on whatever it is put on: the page, or a panel that holds it.
    <Box sx={{ minWidth: 0 }}>
      <Stack
        direction="row"
        sx={{
          pb: 1.5,
          alignItems: "center",
          flexWrap: "wrap",
          gap: 1,
          "&:empty": { display: "none" },
        }}
      >
        {pagination && (
          <Box>
            <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600 }}>
              {label}
            </Typography>
          </Box>
        )}
        {columns.some((column) => column.groupable) && (
          <TextField
            size="small"
            select
            label="Group by"
            value={preferences.grouping[0] ?? ""}
            disabled={locked}
            onChange={(event) =>
              update({ grouping: event.target.value ? [event.target.value] : [], sorting: [] })
            }
            sx={{ minWidth: cards ? 0 : 160, flex: cards ? 1 : undefined }}
          >
            <MenuItem value="">None</MenuItem>
            {columns
              .filter((column) => column.groupable)
              .map((column) => (
                <MenuItem key={column.id} value={column.id}>
                  {column.label}
                </MenuItem>
              ))}
          </TextField>
        )}
        {cards && (
          <>
            <TextField
              size="small"
              select
              label="Sort by"
              value={preferences.sorting[0]?.id ?? ""}
              disabled={locked}
              onChange={(event) =>
                update({
                  sorting: event.target.value ? [{ id: event.target.value, desc: false }] : [],
                })
              }
              sx={{ minWidth: 0, flex: 1 }}
            >
              <MenuItem value="">Saved order</MenuItem>
              {columns
                .filter(
                  (column) =>
                    column.sortable !== false &&
                    column.mobile !== "hidden" &&
                    column.mobile !== "action",
                )
                .map((column) => (
                  <MenuItem key={column.id} value={column.id}>
                    {column.label}
                  </MenuItem>
                ))}
            </TextField>
            {preferences.sorting[0] && (
              <IconButton
                disabled={locked}
                aria-label={
                  preferences.sorting[0].desc ? "Sort lowest first" : "Sort highest first"
                }
                onClick={() =>
                  update({
                    sorting: [
                      { id: preferences.sorting[0]!.id, desc: !preferences.sorting[0]!.desc },
                    ],
                  })
                }
                sx={{ transform: preferences.sorting[0].desc ? "rotate(90deg)" : "rotate(-90deg)" }}
              >
                <Icon name="next" size={18} />
              </IconButton>
            )}
          </>
        )}
        {!cards && preferences.sorting.length > 0 && (
          <Button size="small" disabled={locked} onClick={() => update({ sorting: [] })}>
            Clear sort
          </Button>
        )}
        {!cards && <Box sx={{ flex: 1 }} />}
        {persistence.status}
      </Stack>
      {cards ? (
        <CardRows
          label={label}
          loading={loading}
          columns={columns}
          grouping={preferences.grouping}
          rows={table.getRowModel().rows.map((row) =>
            row.getIsGrouped()
              ? {
                  key: row.id,
                  group: {
                    name: String(row.getValue(row.groupingColumnId!) ?? "Unassigned"),
                    leaves: row.getLeafRows().map((leaf) => leaf.original),
                    expanded: row.getIsExpanded(),
                    toggle: row.getToggleExpandedHandler(),
                  },
                }
              : { key: row.id, row: row.original },
          )}
        />
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id || locked) return;
            const source = String(active.id),
              target = String(over.id);
            if (source.startsWith("column:") && target.startsWith("column:")) {
              update({
                columnOrder: arrayMove(
                  columnIds,
                  columnIds.indexOf(source.slice(7)),
                  columnIds.indexOf(target.slice(7)),
                ),
              });
            } else if (canMoveRows && source.startsWith("row:") && target.startsWith("row:")) {
              const ids = ordered.map(rowId);
              const visibleOrder = arrayMove(
                ids,
                ids.indexOf(source.slice(4)),
                ids.indexOf(target.slice(4)),
              );
              update({
                rowOrder: [
                  ...visibleOrder,
                  ...preferences.rowOrder.filter((key) => !ids.includes(key)),
                ],
              });
            }
          }}
        >
          <TableContainer
            ref={scrollArea}
            tabIndex={0}
            component="section"
            aria-label={label + " scroll area"}
            aria-busy={loading}
            sx={{ overflowX: "auto", height: pagination ? "60vh" : undefined }}
          >
            <Table
              size="small"
              stickyHeader={!!pagination}
              aria-label={label}
              sx={{
                ...(pagination ? { tableLayout: "fixed", minWidth: 1100 } : {}),
                "& td, & th": { px: 1.25, py: 0.6 },
                "& th": {
                  bgcolor: "var(--paper-bg)",
                  height: 44,
                  fontSize: 12.5,
                  borderBottomColor: "var(--app-line-strong)",
                },
                "& td:first-of-type, & th:first-of-type": { pl: 0 },
                "& td:last-of-type, & th:last-of-type": { pr: 0 },
                "& .MuiTableRow-hover:hover": { bgcolor: "action.hover" },
                "& td": { height: pagination ? 64 : 44 },
                "& tbody tr:last-child td": { borderBottom: 0 },
              }}
            >
              <TableHead>
                <SortableContext
                  items={columnIds.map((key) => "column:" + key)}
                  strategy={horizontalListSortingStrategy}
                >
                  <TableRow>
                    {reorder && <TableCell sx={{ width: 36 }} />}
                    {headers.map((header) => (
                      <DraggableHeader
                        key={header.id}
                        id={"column:" + header.column.id}
                        disabled={locked}
                        align={
                          columns.find((column) => column.id === header.column.id)?.align ?? "left"
                        }
                        minWidth={
                          columns.find((column) => column.id === header.column.id)?.minWidth ?? 0
                        }
                        fixedWidth={!!pagination}
                        pinned={header.column.id === "actions"}
                      >
                        {header.column.getCanSort() ? (
                          <TableSortLabel
                            disabled={locked || !header.column.getCanSort()}
                            active={!!header.column.getIsSorted()}
                            direction={header.column.getIsSorted() === "desc" ? "desc" : "asc"}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {columns.find((column) => column.id === header.column.id)?.label}
                          </TableSortLabel>
                        ) : (
                          columns.find((column) => column.id === header.column.id)?.label
                        )}
                      </DraggableHeader>
                    ))}
                  </TableRow>
                </SortableContext>
              </TableHead>
              <TableBody>
                <SortableContext
                  items={ordered.map((row) => "row:" + rowId(row))}
                  strategy={verticalListSortingStrategy}
                >
                  {loading &&
                    Array.from({ length: rows.length || 10 }, (_, index) => (
                      <TableRow key={"loading:" + index} aria-hidden="true">
                        {reorder && <TableCell />}
                        {headers.map((header, cellIndex) => (
                          <TableCell key={header.id}>
                            <Skeleton
                              animation="pulse"
                              width={cellIndex % 2 ? "85%" : "65%"}
                              height={18}
                            />
                            {header.column.id === "category" && (
                              <Skeleton width="45%" height={12} sx={{ mt: 1 }} />
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  {!loading &&
                    table.getRowModel().rows.map((row) =>
                      row.getIsGrouped() ? (
                        <TableRow key={row.id} sx={{ bgcolor: "action.hover" }}>
                          {reorder && <TableCell />}
                          {row.getVisibleCells().map((cell) => {
                            const column = columns.find((item) => item.id === cell.column.id)!;
                            const labelColumn = headers.find(
                              (header) =>
                                !columns.find((item) => item.id === header.column.id)?.aggregate,
                            )?.column.id;
                            return (
                              <TableCell
                                key={cell.id}
                                align={column.align ?? "left"}
                                sx={{
                                  fontWeight: 600,
                                  whiteSpace: "nowrap",
                                  fontVariantNumeric: "tabular-nums",
                                }}
                              >
                                {cell.column.id === labelColumn ? (
                                  <Button
                                    size="small"
                                    onClick={row.getToggleExpandedHandler()}
                                    aria-expanded={row.getIsExpanded()}
                                    startIcon={
                                      <SvgIcon
                                        sx={{
                                          transform: row.getIsExpanded() ? "rotate(90deg)" : "none",
                                        }}
                                      >
                                        <path
                                          d="m9 6 6 6-6 6"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="2"
                                        />
                                      </SvgIcon>
                                    }
                                  >
                                    {String(row.getValue(row.groupingColumnId!) ?? "Unassigned")} (
                                    {row.getLeafRows().length})
                                  </Button>
                                ) : (
                                  column.aggregate?.(row.getLeafRows().map((leaf) => leaf.original))
                                )}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ) : (
                        <DraggableRow
                          key={row.id}
                          id={"row:" + row.id}
                          enabled={canMoveRows}
                          showHandle={reorder}
                        >
                          {row.getVisibleCells().map((cell) => {
                            const column = columns.find((item) => item.id === cell.column.id)!;
                            return (
                              <TableCell
                                key={cell.id}
                                align={column.align ?? "left"}
                                sx={{
                                  whiteSpace: "nowrap",
                                  fontVariantNumeric: "tabular-nums",
                                  minWidth: column.minWidth,
                                  ...(column.id === "actions"
                                    ? { ...pinnedCell, bgcolor: "var(--paper-bg)" }
                                    : {}),
                                }}
                              >
                                {column.render
                                  ? column.render(row.original)
                                  : (column.value(row.original) ?? "—")}
                              </TableCell>
                            );
                          })}
                        </DraggableRow>
                      ),
                    )}
                  {!loading && !rows.length && (
                    <TableRow>
                      <TableCell
                        colSpan={columns.length + (reorder ? 1 : 0)}
                        sx={{ py: "24px !important", color: "text.secondary" }}
                      >
                        {pagination
                          ? "No transactions yet. Refresh to import your bank history."
                          : "No entries yet."}
                      </TableCell>
                    </TableRow>
                  )}
                </SortableContext>
              </TableBody>
            </Table>
          </TableContainer>
        </DndContext>
      )}
      {pagination && (
        <Stack
          component="nav"
          aria-label="Transaction pages"
          direction={{ xs: "column", sm: "row" }}
          sx={{
            py: 1.5,
            gap: 1.5,
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <Box component="output" sx={{ fontSize: 12, color: "text.secondary" }}>
            {loading ? "Loading transactions…" : `${rows.length} transactions on this page`}
          </Box>
          <Pagination
            count={Math.max(
              pagination.knownPageCount,
              pagination.pageIndex + (pagination.hasNext ? 2 : 1),
            )}
            page={pagination.pageIndex + 1}
            disabled={pagination.loading}
            onChange={(_, page) => {
              if (page - 1 < pagination.knownPageCount) pagination.onPage(page - 1);
              else pagination.onNext();
            }}
            color="primary"
            shape="rounded"
            siblingCount={0}
            boundaryCount={1}
            getItemAriaLabel={(type, page) =>
              type === "page"
                ? `Go to page ${page}`
                : type === "next"
                  ? "Next page"
                  : type === "previous"
                    ? "Previous page"
                    : "More pages"
            }
            sx={{ "& .MuiPaginationItem-root": { fontVariantNumeric: "tabular-nums" } }}
          />
        </Stack>
      )}
    </Box>
  );
}
function DraggableHeader({
  id,
  disabled,
  children,
  align,
  minWidth,
  fixedWidth,
  pinned,
}: {
  readonly id: string;
  readonly disabled: boolean;
  readonly align: "left" | "right";
  readonly minWidth: number;
  readonly fixedWidth: boolean;
  readonly pinned: boolean;
  readonly children: ReactNode;
}) {
  const { setNodeRef, transform, transition, attributes, listeners } = useSortable({
    id,
    disabled,
  });
  return (
    <TableCell
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      align={align}
      sx={{
        whiteSpace: "nowrap",
        minWidth,
        width: fixedWidth ? minWidth || 160 : undefined,
        position: "relative",
        ...(pinned ? pinnedCell : {}),
        "& .column-drag": { opacity: 0.45 },
        // With a mouse the handle floats in on hover, so it costs the column no width.
        "@media (hover: hover)": {
          "& .column-drag": {
            position: "absolute",
            right: 2,
            top: "50%",
            transform: "translateY(-50%)",
            bgcolor: "var(--paper-bg)",
            opacity: 0,
          },
        },
        "&:hover .column-drag, &:focus-within .column-drag": { opacity: 1 },
      }}
    >
      {children}
      <IconButton
        size="small"
        disabled={disabled}
        {...attributes}
        {...listeners}
        className="column-drag"
        aria-label={"Move " + id.slice(7) + " column"}
        sx={{ fontSize: 14, p: 0.25, ml: 0.25, cursor: "grab" }}
      >
        <DragHandle />
      </IconButton>
    </TableCell>
  );
}
function DraggableRow({
  id,
  enabled,
  showHandle,
  children,
}: {
  readonly id: string;
  readonly enabled: boolean;
  readonly showHandle: boolean;
  readonly children: ReactNode;
}) {
  const { setNodeRef, transform, transition, attributes, listeners } = useSortable({
    id,
    disabled: !enabled,
  });
  return (
    <TableRow
      hover
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {showHandle && (
        <TableCell>
          <Tooltip title={enabled ? "Drag to reorder" : "Clear grouping and sorting to reorder"}>
            <span>
              <IconButton
                size="small"
                disabled={!enabled}
                {...attributes}
                {...listeners}
                aria-label="Move row"
                sx={{ fontSize: 16, cursor: "grab" }}
              >
                <DragHandle />
              </IconButton>
            </span>
          </Tooltip>
        </TableCell>
      )}
      {children}
    </TableRow>
  );
}

function DragHandle() {
  return (
    <SvgIcon sx={{ fontSize: 16 }}>
      <path
        d="M5 9h14M5 15h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </SvgIcon>
  );
}

// Row actions stay in view however far a wide table is scrolled sideways.
const pinnedCell = {
  position: "sticky",
  right: 0,
  zIndex: 1,
  boxShadow: "-1px 0 0 var(--app-line)",
} as const;
type CardRow<T> =
  | { key: string; row: T; group?: undefined }
  | {
      key: string;
      row?: undefined;
      group: { name: string; leaves: T[]; expanded: boolean; toggle: () => void };
    };
const blank = (value: string | number | null) =>
  value === null || value === "" || value === "—" || value === "Unassigned";
const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
// Cell controls are sized for table columns; inside a card they take the space they are given.
const fluid = {
  minWidth: 0,
  "& .MuiTextField-root": { minWidth: 0, width: "100%", ml: 0 },
} as const;

/** The phone layout: each row is a card, so no value ever sits off-screen. */
function CardRows<T extends object>({
  label,
  loading,
  columns,
  grouping,
  rows,
}: {
  readonly label: string;
  readonly loading: boolean;
  readonly columns: DataColumn<T>[];
  readonly grouping: string[];
  readonly rows: CardRow<T>[];
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const role = (column: DataColumn<T>, index: number) =>
    column.mobile ??
    (index === 0
      ? "title"
      : column.id === "actions"
        ? "action"
        : column.align === "right"
          ? "stat"
          : column.render
            ? "field"
            : "meta");
  const roles = columns.map(role);
  const pick = (wanted: string) => columns.filter((_, index) => roles[index] === wanted);
  const title = pick("title")[0] ?? columns[0]!;
  const value = pick("value")[0] ?? pick("stat")[0];
  const stats = pick("stat").filter((column) => column !== value);
  const meta = pick("meta").filter((column) => !grouping.includes(column.id));
  const fields = pick("field");
  const action = pick("action")[0];
  const cell = (column: DataColumn<T>, row: T) =>
    column.render ? column.render(row) : (column.value(row) ?? "—");
  if (loading)
    return (
      <Box aria-hidden sx={{ pb: 1 }}>
        {Array.from({ length: 5 }, (_, index) => (
          <Box key={index} sx={{ py: 1.5, borderTop: 1, borderColor: "divider" }}>
            <Skeleton width={index % 2 ? "70%" : "55%"} height={20} />
            <Skeleton width="40%" height={14} sx={{ mt: 0.75 }} />
          </Box>
        ))}
      </Box>
    );
  if (!rows.length)
    return (
      <Typography sx={{ py: 3, fontSize: 14, color: "text.secondary" }}>No entries yet.</Typography>
    );
  return (
    <Box component="ul" aria-label={label} sx={{ listStyle: "none", m: 0, p: 0 }}>
      {rows.map((item) => {
        if (item.group)
          return (
            <Box
              component="li"
              key={item.key}
              sx={{ borderTop: 1, borderColor: "divider", bgcolor: "action.hover" }}
            >
              <Button
                fullWidth
                color="inherit"
                onClick={item.group.toggle}
                aria-expanded={item.group.expanded}
                sx={{
                  justifyContent: "space-between",
                  gap: 1.5,
                  px: 1.75,
                  borderRadius: 0,
                  fontSize: 13.5,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Box
                    component="span"
                    sx={{
                      display: "flex",
                      color: "text.secondary",
                      transform: item.group.expanded ? "rotate(90deg)" : "none",
                    }}
                  >
                    <Icon name="chevron" size={14} width={2} />
                  </Box>
                  {sentence(item.group.name)}
                  <Box component="span" sx={{ color: "text.secondary", fontWeight: 500 }}>
                    {item.group.leaves.length}
                  </Box>
                </Box>
                <span>{value?.aggregate?.(item.group.leaves)}</span>
              </Button>
            </Box>
          );
        const row = item.row;
        const summary = [...meta, ...(fields.length > 1 ? fields : [])]
          .filter((column) => !grouping.includes(column.id))
          .map((column) => column.value(row))
          .filter((text) => !blank(text))
          .map((text) => sentence(String(text)));
        const shownFields = fields.filter((column) => !blank(column.value(row)));
        const expandable = fields.length > 1;
        const expanded = !!open[item.key];
        return (
          <Box component="li" key={item.key} sx={{ py: 1.5, borderTop: 1, borderColor: "divider" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minHeight: 32 }}>
              <Box sx={{ ...fluid, flex: 1, fontSize: 15, fontWeight: 550 }}>
                {cell(title, row)}
              </Box>
              {value && (
                <Box
                  sx={{
                    ...fluid,
                    flexShrink: 0,
                    maxWidth: "46%",
                    textAlign: "right",
                    fontSize: 15,
                    fontWeight: 600,
                    fontVariantNumeric: "tabular-nums",
                    "& .MuiTextField-root": { minWidth: 0, width: 128, ml: 0 },
                  }}
                >
                  {cell(value, row)}
                </Box>
              )}
            </Box>
            {stats.length > 0 && (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: 1.25,
                  mt: 1,
                }}
              >
                {stats.map((column) => (
                  <Box key={column.id} sx={fluid}>
                    <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
                      {column.label}
                    </Typography>
                    <Box
                      sx={{
                        mt: 0.25,
                        fontSize: 13.5,
                        fontVariantNumeric: "tabular-nums",
                        "& input": { textAlign: "left" },
                      }}
                    >
                      {cell(column, row)}
                    </Box>
                  </Box>
                ))}
              </Box>
            )}
            {(summary.length > 0 || expandable || (action && !expandable)) && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5, minHeight: 30 }}>
                <Typography
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontSize: 12.5,
                    color: "text.secondary",
                    overflowWrap: "anywhere",
                  }}
                >
                  {summary.join(" · ")}
                </Typography>
                {action && !expandable && <Box sx={{ flexShrink: 0 }}>{cell(action, row)}</Box>}
                {expandable && (
                  <Button
                    size="small"
                    color="inherit"
                    aria-expanded={expanded}
                    onClick={() => setOpen((current) => ({ ...current, [item.key]: !expanded }))}
                    endIcon={
                      <Box
                        component="span"
                        sx={{ display: "flex", transform: expanded ? "rotate(180deg)" : "none" }}
                      >
                        <Icon name="down" size={16} />
                      </Box>
                    }
                    sx={{ flexShrink: 0, mr: -1, color: "text.secondary", fontSize: 12.5 }}
                  >
                    {expanded ? "Less" : "Edit"}
                  </Button>
                )}
              </Box>
            )}
            {(expandable ? expanded : shownFields.length > 0) && (
              <Box sx={{ mt: 0.5 }}>
                {(expandable ? fields : shownFields).map((column) => (
                  <Box
                    key={column.id}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 2,
                      minHeight: 44,
                    }}
                  >
                    <Typography sx={{ fontSize: 13, color: "text.secondary", flexShrink: 0 }}>
                      {column.label}
                    </Typography>
                    <Box sx={{ ...fluid, flex: "0 1 62%", display: "flex", justifyContent: "end" }}>
                      {cell(column, row)}
                    </Box>
                  </Box>
                ))}
                {expandable && action && (
                  <Box sx={{ display: "flex", justifyContent: "end", mr: -1 }}>
                    {cell(action, row)}
                  </Box>
                )}
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
}
