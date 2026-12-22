import { describe, expect, it } from "vitest";
import {
  csvEntryKind,
  displayEntryKind,
  entryKindLabel,
  formEntryKindForTransaction,
  isSaveEntry,
  storageKindForEntryKind,
  storageKindForFormKind,
} from "@/lib/entry-kind";
import type { LedgerAccount } from "@/lib/types";

const accountKindById = new Map<string, LedgerAccount["kind"]>([
  ["cash", "cash"],
  ["bank", "bank"],
  ["savings", "savings"],
]);

describe("three entry types only", () => {
  it("Save is stored as the existing transfer-to-savings mechanics", () => {
    expect(storageKindForEntryKind("expense")).toBe("expense");
    expect(storageKindForEntryKind("income")).toBe("income");
    expect(storageKindForEntryKind("save")).toBe("transfer");
  });

  it("a stored transfer into savings displays as Save", () => {
    const tx = { kind: "transfer" as const, toAccountId: "savings" };
    expect(displayEntryKind(tx, accountKindById)).toBe("save");
    expect(isSaveEntry(tx, accountKindById)).toBe(true);
    expect(entryKindLabel("save")).toBe("Save");
    expect(csvEntryKind(tx, accountKindById)).toBe("save");
  });

  it("expense and income display as themselves", () => {
    expect(
      displayEntryKind({ kind: "expense", toAccountId: null }, accountKindById),
    ).toBe("expense");
    expect(
      displayEntryKind({ kind: "income", toAccountId: "bank" }, accountKindById),
    ).toBe("income");
  });

  it("a legacy transfer not into savings stays a graceful legacy move", () => {
    const legacy = { kind: "transfer" as const, toAccountId: "cash" };
    expect(displayEntryKind(legacy, accountKindById)).toBe("legacy-move");
    expect(isSaveEntry(legacy, accountKindById)).toBe(false);
    expect(entryKindLabel("legacy-move")).toBe("Moved");
    // CSV keeps the truthful old kind for legacy rows.
    expect(csvEntryKind(legacy, accountKindById)).toBe("transfer");
    // Unknown/archived destination also degrades gracefully, never crashes.
    expect(
      displayEntryKind(
        { kind: "transfer", toAccountId: "gone" },
        accountKindById,
      ),
    ).toBe("legacy-move");
    expect(
      displayEntryKind({ kind: "transfer", toAccountId: null }, accountKindById),
    ).toBe("legacy-move");
  });

  it("editing maps Save to Save and legacy moves to their own state", () => {
    expect(
      formEntryKindForTransaction(
        { kind: "transfer", toAccountId: "savings" },
        accountKindById,
      ),
    ).toBe("save");
    expect(
      formEntryKindForTransaction(
        { kind: "transfer", toAccountId: "bank" },
        accountKindById,
      ),
    ).toBe("legacy-move");
    // Saving either form state back writes the same storage kind it had.
    expect(storageKindForFormKind("save")).toBe("transfer");
    expect(storageKindForFormKind("legacy-move")).toBe("transfer");
    expect(storageKindForFormKind("expense")).toBe("expense");
    expect(storageKindForFormKind("income")).toBe("income");
  });
});
