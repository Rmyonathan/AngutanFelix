import { LossOwner, UnitStatusCode } from "@prisma/client";

export type UnitStatusMeta = {
  code: UnitStatusCode;
  label: string;
  shortLabel: string;
  defaultOwner: LossOwner;
  category: "EWH" | "STANDBY" | "DELAY" | "BD";
};

export const UNIT_STATUS_COLUMNS: UnitStatusMeta[] = [
  {
    code: UnitStatusCode.EWH,
    label: "Effective Working Hours (EWH)",
    shortLabel: "EWH",
    defaultOwner: LossOwner.NONE,
    category: "EWH",
  },
  {
    code: UnitStatusCode.S9_STOP_OPS,
    label: "S9 Stop Ops (ROM Full / Weather Stop)",
    shortLabel: "S9 Stop Ops",
    defaultOwner: LossOwner.OWNER_PKP,
    category: "STANDBY",
  },
  {
    code: UnitStatusCode.S_RAIN,
    label: "Standby Hujan (Rain / Slippery)",
    shortLabel: "S Hujan",
    defaultOwner: LossOwner.OWNER_PKP,
    category: "STANDBY",
  },
  {
    code: UnitStatusCode.S_NO_OP,
    label: "Standby No Operator",
    shortLabel: "S No Op",
    defaultOwner: LossOwner.INTERNAL,
    category: "STANDBY",
  },
  {
    code: UnitStatusCode.D_QUEUE,
    label: "Delay Antrian (Queue / Dumping)",
    shortLabel: "D Queue",
    defaultOwner: LossOwner.OWNER_PKP,
    category: "DELAY",
  },
  {
    code: UnitStatusCode.D_INTERNAL,
    label: "Delay Internal",
    shortLabel: "D Internal",
    defaultOwner: LossOwner.INTERNAL,
    category: "DELAY",
  },
  {
    code: UnitStatusCode.BD,
    label: "Breakdown (BD)",
    shortLabel: "BD",
    defaultOwner: LossOwner.PLANT,
    category: "BD",
  },
];

export const LOSS_OWNER_LABEL: Record<LossOwner, string> = {
  NONE: "None",
  PLANT: "Plant",
  OWNER_PKP: "Owner (PKP)",
  INTERNAL: "Internal",
};
