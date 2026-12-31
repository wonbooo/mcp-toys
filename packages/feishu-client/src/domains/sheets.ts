import { FeishuError } from "../errors.ts";
import type { FeishuHttpClient } from "../http.ts";
import { extractQueryParam, extractToken } from "../ids.ts";
import { asArray, asNumber, asString, isRecord, type Raw } from "../util.ts";

export type SheetValueRenderOption = "ToString" | "Formula" | "FormattedValue" | "UnformattedValue";

export interface SheetValueRange {
  spreadsheetToken: string;
  range: string;
  majorDimension?: string;
  values: unknown[][];
  revision?: number;
}

export interface SheetWriteResult {
  spreadsheetToken: string;
  updatedRange?: string;
  updatedRows?: number;
  updatedColumns?: number;
  updatedCells?: number;
  revision?: number;
}

export interface SheetMeta {
  sheetId: string;
  title: string;
  index?: number;
  hidden?: boolean;
  rowCount?: number;
  columnCount?: number;
  frozenRowCount?: number;
  frozenColumnCount?: number;
}

export class SheetsApi {
  private readonly api: FeishuHttpClient;

  constructor(api: FeishuHttpClient) {
    this.api = api;
  }

  async listSheets(input: { spreadsheet: string }): Promise<{
    spreadsheetToken: string;
    items: SheetMeta[];
  }> {
    const spreadsheetToken = extractToken(input.spreadsheet);
    const data = await this.api.get<Raw>(
      `/open-apis/sheets/v3/spreadsheets/${encodeURIComponent(spreadsheetToken)}/sheets/query`,
      { tokenType: "auto" },
    );

    return {
      spreadsheetToken,
      items: asArray(data.sheets).filter(isRecord).map(normalizeSheet),
    };
  }

  async readValues(input: {
    spreadsheet: string;
    range: string;
    valueRenderOption?: SheetValueRenderOption;
  }): Promise<SheetValueRange> {
    const spreadsheetToken = extractToken(input.spreadsheet);
    const range = normalizeRange(input.spreadsheet, input.range);

    const data = await this.api.get<Raw>(
      `/open-apis/sheets/v2/spreadsheets/${encodeURIComponent(
        spreadsheetToken,
      )}/values/${encodeRange(range)}`,
      {
        query: { valueRenderOption: input.valueRenderOption },
        tokenType: "auto",
      },
    );
    if (
      !isRecord(data.valueRange) ||
      (data.valueRange.values != null &&
        (!Array.isArray(data.valueRange.values) || !data.valueRange.values.every(Array.isArray)))
    )
      throw new FeishuError("未读取到完整表格范围。", { kind: "config" });
    const valueRange = data.valueRange;

    return {
      spreadsheetToken: asString(data.spreadsheetToken) ?? spreadsheetToken,
      range: asString(valueRange.range) ?? range,
      majorDimension: asString(valueRange.majorDimension),
      values: toRows(valueRange.values),
      revision: asNumber(data.revision),
    };
  }

  async writeValues(input: {
    spreadsheet: string;
    range: string;
    values: unknown[][];
  }): Promise<SheetWriteResult> {
    if (!Array.isArray(input.values) || input.values.length === 0) {
      throw new FeishuError("values 不能为空，至少传入一行。", { kind: "config" });
    }

    const spreadsheetToken = extractToken(input.spreadsheet);
    const range = normalizeRange(input.spreadsheet, input.range);
    const values = input.values.map((row) => row.map(normalizeCellValue));
    const data = await this.api.request<Raw>(
      "PUT",
      `/open-apis/sheets/v2/spreadsheets/${encodeURIComponent(spreadsheetToken)}/values`,
      {
        body: { valueRange: { range, values } },
        tokenType: "auto",
      },
    );

    return {
      spreadsheetToken: asString(data.spreadsheetToken) ?? spreadsheetToken,
      updatedRange: asString(data.updatedRange),
      updatedRows: asNumber(data.updatedRows),
      updatedColumns: asNumber(data.updatedColumns),
      updatedCells: asNumber(data.updatedCells),
      revision: asNumber(data.revision),
    };
  }
}

/**
 * 支持三种写法：
 * - `Sheet1!A1:D10`
 * - `<sheetId>!A1:D10`
 * - `A1:D10`（会从表格链接的 `?sheet=` 参数补上 sheet）
 */
export function normalizeRange(spreadsheet: string, range: string): string {
  const trimmed = range.trim();
  if (!trimmed) {
    throw new FeishuError("range 不能为空，例如 Sheet1!A1:D10。", { kind: "config" });
  }
  if (trimmed.includes("!")) return trimmed;

  const sheet = extractQueryParam(spreadsheet, "sheet");
  return sheet ? `${sheet}!${trimmed}` : trimmed;
}

function encodeRange(range: string): string {
  return encodeURIComponent(range).replace(/%21/gi, "!").replace(/%3A/gi, ":");
}

/** 飞书表格 v2 写入接口不接受布尔值，统一写成字符串。 */
function normalizeCellValue(value: unknown): unknown {
  return typeof value === "boolean" ? String(value) : value;
}

function toRows(raw: unknown): unknown[][] {
  return asArray(raw)
    .filter(Array.isArray)
    .map((row) => row as unknown[]);
}

function normalizeSheet(raw: Raw): SheetMeta {
  const grid = isRecord(raw.grid_properties) ? raw.grid_properties : {};
  return {
    sheetId: asString(raw.sheet_id) ?? "",
    title: asString(raw.title) ?? "",
    index: asNumber(raw.index),
    hidden: raw.hidden === true,
    rowCount: asNumber(grid.row_count),
    columnCount: asNumber(grid.column_count),
    frozenRowCount: asNumber(grid.frozen_row_count),
    frozenColumnCount: asNumber(grid.frozen_column_count),
  };
}
