import { usePensions } from "../app/PensionProvider";
import { SwitchPill } from "./SwitchPill";

// The app-wide choice of whether pensions count, offered wherever a total depends on it.
export function PensionSwitch() {
  const pensions = usePensions();
  return (
    <SwitchPill
      label="Include pensions"
      checked={pensions.include}
      disabled={!pensions.ready}
      onChange={pensions.set}
    />
  );
}
