import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const react = React.createElement;
const stub = ({children}) => react("div", null, children);
const defaultModule = (value) => ({ __esModule: true, default: value });
const module = { exports: {} };
const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync("components/overview/FacilityOverviewDashboard.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  reportDiagnostics: true,
});
assert.equal(diagnostics.length, 0);
runInNewContext(outputText, {exports:module.exports,require(id) {
  if (id.endsWith(".module.css")) return defaultModule(new Proxy({}, {get:(_,key)=>String(key)}));
  if (id === "next/link") return defaultModule(({href, children})=> react("a",{href},children));
  if (id === "recharts") return new Proxy({}, {get:()=>stub});
  if (id === "lucide-react") return new Proxy({}, {get:()=>() => react("svg")});
  if (id.endsWith("/facilityTwinRegistry")) return {resolveFacilityTwin:()=>({available:false})};
  if (id.endsWith("/LunaEmbeddedTwinLazy")) return {LunaEmbeddedTwinLazy:stub};
  if (id.startsWith("@/components/ois/")) return defaultModule(stub);
  return require(id);
}});
const Page = module.exports.default;
const zeros = {
  loading:false, facilityName:"Fixture estate", homes:[], buildings:[], devices:[], maintenance:[],
  visitors:[], cameras:[], cameraEvents:[], notifications:[], attention:[], infrastructure:null,
  utilities:[], twin:null, awareness:null,
};
const render = (data) => renderToStaticMarkup(react(Page,{data}));
const healthy = render(zeros);
assert.match(healthy, /No open work orders/);
assert.match(healthy, /No issues in the sources checked/);
assert.match(healthy, /0 visitors today/);
const partial = render({...zeros, unavailable:["maintenance","attention","cameraEvents"], visitors:[{status:"checked_in"}]});
assert.match(partial, /Work orders unavailable/);
assert.match(partial, /Attention data incomplete/);
assert.match(partial, /Camera events incomplete/);
assert.match(partial, /1 visitors today/);
assert.doesNotMatch(partial, /No open work orders|No issues in the sources checked|0 recent events/);
console.log("Facility Overview rendered states passed: verified zero, unavailable and independent successful feed.");
