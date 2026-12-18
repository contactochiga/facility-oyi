#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const page = await readFile(new URL("../app/(protected)/wallets/page.tsx", import.meta.url), "utf8");
const topbar = await readFile(new URL("../components/shell/ShellTopbar.tsx", import.meta.url), "utf8");

for (const label of ["Overview", "Transactions", "Wallets", "Service Payments", "Billing", "Reports"]) assert.match(page, new RegExp(label));
for (const metric of ["Money received", "Service payments", "Pending payments", "Facility wallet value", "Transactions", "Financial attention"]) assert.match(page, new RegExp(metric, "i"));
for (const source of ["facilityService.overview", "listEstateServicePayments", "listInfrastructureServiceTransactions", "listInfrastructureServiceAccounts", "serviceConfigService.list", "loadOperationalRecommendations", "loadOyiCoreExecutionHistory", "facility:realtime-event"]) assert.match(page, new RegExp(source.replaceAll(".", "\\.")));
for (const section of ["Collection Flow", "Payment Breakdown", "Recent Transactions", "Financial Summary", "Quick Actions", "Financial Attention", "Payment Status"]) assert.match(page, new RegExp(section));
assert.match(page, /Finance reports cannot be exported yet/);
assert.match(page, /not an estate-wide resident-wallet list/);
assert.match(page, /Status of the records shown above/);
assert.match(page, /Payment credentials, tokens, provider secrets, and private instruments are never rendered/);
assert.match(topbar, /Wallet activity, service payments, and financial operations/);
assert.doesNotMatch(page, /New Transaction|Create Invoice|Approve Bills|Create Budget|Account Statement/);
assert.doesNotMatch(page, /24\.68M|16\.32M|8\.36M|11\.45M|32\.18M|Salaries|Cleaning payroll|Office Rent/);
assert.doesNotMatch(page, />Refresh</);

console.log("Facility Finance workspace smoke passed.");

const shell = await readFile(new URL("../app/(protected)/oyi-home-preview/FacilityHomePreview.tsx", import.meta.url), "utf8");
assert.match(page, /data-finance-surface/);
assert.match(page, /bg-\[var\(--card\)\]/);
assert.doesNotMatch(page, /<OisCard|<FacilityMetricCard|bg-black|bg-\[#0b0f15\]/);
assert.match(page, /<OisDrawer appearance="workspace"/);
assert.match(page, /Finance records are unavailable/);
assert.match(page, /!error && !loading && view === "overview"/);
assert.doesNotMatch(page, /listEstateServicePayments\([^)]*\)\.catch|listInfrastructureServiceTransactions\([^)]*\)\.catch/);
assert.match(shell, /const sharedComposer = [^;]+workspace === "wallets"/);
