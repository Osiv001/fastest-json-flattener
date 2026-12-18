import fs from "node:fs";
import path from "node:path";

const NEED_QUOTE_RE = /[",\r\n]/;
const QUOTE_RE = /"/g;

function csvCell(value: string): string {
  if (NEED_QUOTE_RE.test(value)) {
    return '"' + (value.indexOf('"') !== -1 ? value.replace(QUOTE_RE, '""') : value) + '"';
  }
  return value;
}

interface TrieNode {
  colId: number;
  fullName: string;
  prefixDot: string;
  children: Record<string, TrieNode> | null;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

for (const filename of fs.readdirSync(inputDir)) {
  if (!filename.endsWith(".in")) continue;

  const input = JSON.parse(
    fs.readFileSync(path.join(inputDir, filename), "utf8")
  ) as Record<string, unknown>[];
  const outPath = path.join(outputDir, filename.slice(0, -3) + ".out");

  const rowCount = input.length;
  if (rowCount === 0) {
    fs.writeFileSync(outPath, "\n");
    continue;
  }

  const colMap: Record<string, number> = Object.create(null);
  const colNames: string[] = [];
  const rootChildren: Record<string, TrieNode> = Object.create(null);
  const rowStart = new Int32Array(rowCount + 1);
  const cellCols: number[] = [];
  const cellVals: string[] = [];
  let cellCount = 0;

  function getColId(name: string): number {
    let id = colMap[name];
    if (id === undefined) {
      id = colNames.length;
      colMap[name] = id;
      colNames.push(name);
    }
    return id;
  }

  function walkObj(
    obj: Record<string, unknown>,
    parentChildren: Record<string, TrieNode>,
    prefixDot: string
  ): void {
    for (const key in obj) {
      let node = parentChildren[key];
      if (node === undefined) {
        const fullName = prefixDot === "" ? key : prefixDot + key;
        node = { colId: -1, fullName, prefixDot: "", children: null };
        parentChildren[key] = node;
      }

      const item = obj[key];
      if (item !== null && typeof item === "object") {
        if (Array.isArray(item)) {
          let colId = node.colId;
          if (colId === -1) {
            colId = getColId(node.fullName);
            node.colId = colId;
          }
          cellCols[cellCount] = colId;
          cellVals[cellCount] = item.length === 0 ? "[]" : csvCell(JSON.stringify(item));
          cellCount++;
        } else {
          let ch = node.children;
          if (ch === null) {
            ch = Object.create(null);
            node.children = ch;
            node.prefixDot = node.fullName + ".";
          }
          walkObj(item as Record<string, unknown>, ch!, node.prefixDot);
        }
      } else {
        let colId = node.colId;
        if (colId === -1) {
          colId = getColId(node.fullName);
          node.colId = colId;
        }
        if (item !== null) {
          const t = typeof item;
          if (t === "string") {
            if ((item as string).length !== 0) {
              cellCols[cellCount] = colId;
              cellVals[cellCount] = csvCell(item as string);
              cellCount++;
            }
          } else if (t === "number") {
            cellCols[cellCount] = colId;
            cellVals[cellCount] = "" + item;
            cellCount++;
          } else {
            cellCols[cellCount] = colId;
            cellVals[cellCount] = item ? "true" : "false";
            cellCount++;
          }
        }
      }
    }
  }

  for (let r = 0; r < rowCount; r++) {
    rowStart[r] = cellCount;
    walkObj(input[r], rootChildren, "");
  }
  rowStart[rowCount] = cellCount;

  const colCount = colNames.length;
  if (colCount === 0) {
    fs.writeFileSync(outPath, "\n".repeat(rowCount + 1));
    continue;
  }

  colNames.sort();
  const rank = new Int32Array(colCount);
  for (let i = 0; i < colCount; i++) {
    const name = colNames[i];
    rank[colMap[name]] = i;
    colNames[i] = csvCell(name);
  }

  const lines: string[] = new Array(rowCount + 1);
  lines[0] = colNames.join(",");

  const commas = ",".repeat(colCount);
  const emptyRow = commas.slice(0, colCount - 1);
  const sparseLimit = Math.min(48, colCount >> 2);
  const rowBuf: string[] = new Array(colCount).fill("");
  const tmpPos = new Int32Array(sparseLimit + 1);
  const tmpVal: string[] = new Array(sparseLimit + 1);

  for (let r = 0; r < rowCount; r++) {
    const start = rowStart[r];
    const end = rowStart[r + 1];
    const k = end - start;
    if (k === 0) {
      lines[r + 1] = emptyRow;
      continue;
    }

    if (k > sparseLimit || colCount <= 32) {
      for (let j = start; j < end; j++) {
        rowBuf[rank[cellCols[j]]] = cellVals[j];
      }
      lines[r + 1] = rowBuf.join(",");
      for (let j = start; j < end; j++) {
        rowBuf[rank[cellCols[j]]] = "";
      }
    } else {
      for (let i = 0; i < k; i++) {
        const pos = rank[cellCols[start + i]];
        const val = cellVals[start + i];
        let p = i;
        while (p > 0 && tmpPos[p - 1] > pos) {
          tmpPos[p] = tmpPos[p - 1];
          tmpVal[p] = tmpVal[p - 1];
          p--;
        }
        tmpPos[p] = pos;
        tmpVal[p] = val;
      }

      let out = "";
      let prev = 0;
      for (let i = 0; i < k; i++) {
        const pos = tmpPos[i];
        const gap = pos - prev;
        if (gap > 0) out += commas.slice(0, gap);
        out += tmpVal[i];
        prev = pos;
      }
      const tail = colCount - 1 - prev;
      if (tail > 0) out += commas.slice(0, tail);
      lines[r + 1] = out;
    }
  }

  fs.writeFileSync(outPath, lines.join("\n") + "\n");
}
