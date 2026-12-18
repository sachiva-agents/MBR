import { formatCsv } from "../src/utils/reportCsv.js";

test("CSV preserves quotes, Unicode, multiline cells and zero balances", () => {
  const rows = [["Guest", "Balance"], ['Das, "R"\nGuest', 0], ["\u0930\u093e\u092e", -12.5]];
  expect(formatCsv(rows)).toBe('\uFEFF"Guest","Balance"\r\n"Das, ""R""\nGuest","0"\r\n"\u0930\u093e\u092e","-12.5"\r\n');
});

test("CSV treats formula-like text as text and retains numeric adjustments", () => {
  expect(formatCsv([["=1+1", " @abc", "-0.01"]])).toContain('"\'=1+1","\' @abc","-0.01"');
});
