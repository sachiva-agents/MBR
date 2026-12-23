const fs=require("node:fs");
const path=require("node:path");
const schema=fs.readFileSync(path.join(__dirname,"../../schema-v4.sql"),"utf8");
const definitions=new Map();
for (const match of schema.matchAll(/^CREATE TABLE IF NOT EXISTS `(\w+)` \([\s\S]*?^\) ENGINE=[^;]+;/gm)) {
  definitions.set(match[1],match[0]);
}
module.exports=function tableDefinition(name) {
  if (!definitions.has(name)) throw Error("No canonical table definition for "+name);
  return definitions.get(name);
};
