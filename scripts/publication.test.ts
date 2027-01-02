import test from "node:test";
import assert from "node:assert/strict";
import fixture from "../demo/fixtures/diagnosis.v2.json";
import { EnrichedDiagnosis } from "../src/lib/schema";
import { accountLabels, exportSlug, publishedDiagnosis, reportDate, resolutionText } from "../src/lib/snapshot";
import { diff } from "../src/lib/versionDiff";
import { buildDiagnosisPdf } from "../src/lib/pdfReport";

test("history recognizes routing, same-ID topic and resolution edits", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const next = structuredClone(d);
  next.process.flows.reverse();
  assert.deepEqual(diff(d, next).lines, ["No diagnosis changes"]);
  next.process.flows[0].isLoopBack = !next.process.flows[0].isLoopBack;
  next.contradictions[0].topic = "Updated exception";
  next.process.steps[0].tool = "excel";
  const lines = diff(d, next).lines.join(" ");
  assert.match(lines, /connections changed/);
  assert.match(lines, /Updated exception/);
  assert.match(lines, /Updated steps/);
  const resolved = structuredClone(next);
  resolved.contradictions[0].resolutionStatus = "both_true";
  assert.match(diff(next, resolved).lines.join(" "), /Updated exception/);
  const trimmed = structuredClone(next);
  const removedTopic = trimmed.contradictions[0].topic;
  trimmed.contradictions = trimmed.contradictions.slice(1);
  assert.match(diff(next, trimmed).lines.join(" "), new RegExp(removedTopic));
});

test("publish only snapshot quotes with verified locations, including claims copied from evidence", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const a = d.contradictions[0].statementA;
  const e = {...a.evidence[0],sourceId:"allowed", quote:"unverified text",verified:false};
  a.claim = e.quote;
  a.evidence = [e];
  d.problems[0].evidence = [e,{...e,verified:true,sourceId:"other"}, {...e,quote:"confirmed",verified:true,matchedLocation:"L88"}];
  const output = publishedDiagnosis(d,'["allowed"]');
  assert.doesNotMatch(JSON.stringify(output), /unverified text/);
  assert.equal(output.problems[0].evidence.length,1);
  assert.equal(output.problems[0].evidence[0].location,"L88");
  assert.ok(output.assumptions.some(a=>a.id.startsWith("review_step:")));
});

test("PDF reports the actual approval date and closed resolution, omits unverified quotes", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const c = d.contradictions[0];
  c.resolutionStatus = "resolved";
  c.resolutionNote = "Confirmed Friday";
  c.questionToResolve = "Obsolete question";
  c.statementA.evidence[0].verified = false;
  c.statementA.evidence[0].quote = "Withheld quote";
  const input = {status:"approved", createdAt:new Date("2025-11-29"), approvedAt:new Date("2026-02-11"),
    clientName:"Demo",industry:null,versionNumber:2,approvedBy:"Reviewer",sourceCount:4,diagnosis:d};
  assert.equal(reportDate({...input,approvedAt:null}),"Approval date unavailable");
  assert.equal(reportDate({...input,status:"draft"}),"2025-11-29");
  assert.match(resolutionText(c), /Resolved/);
  const text = Buffer.from(buildDiagnosisPdf(input)).toString();
  assert.match(text,/2026-02-11/);
  assert.match(text,/Confirmed Friday/);
  assert.doesNotMatch(text,/2025-11-29|Obsolete question|Withheld quote/);
});

test("role-attributed account labels replace generic Said vs. Done wording in reports", () => {
  const d = EnrichedDiagnosis.parse(fixture);
  const [labelA, labelB] = accountLabels(d.contradictions[0]);
  assert.equal(labelA, "Owner");
  assert.match(labelB, /Office|Data/);
  assert.deepEqual(
    accountLabels({ statementA: { evidence: [] }, statementB: { evidence: [{ speakerRole: null }] } }),
    ["First account", "Data"],
  );
  const pdf = Buffer.from(buildDiagnosisPdf({
    status: "approved", createdAt: new Date("2025-11-29"), approvedAt: new Date("2026-02-11"),
    clientName: "Oak & Joint Carpentry", industry: "Carpentry", versionNumber: 2,
    approvedBy: "Reviewer", sourceCount: 4, diagnosis: d,
  })).toString();
  assert.match(pdf, /3\. Conflicting Accounts/);
  assert.match(pdf, /Owner:/);
  assert.doesNotMatch(pdf, /Said vs\. Done/i);
});

test("exportSlug preserves Latin accents and strips unsafe filename characters", () => {
  assert.equal(exportSlug("São João & Filhos"), "Sao-Joao-Filhos");
  assert.equal(exportSlug("../secret\r\nname"), "secret-name");
  assert.equal(exportSlug("   ///   "), "diagnosis");
  assert.equal(exportSlug("///", "src_1"), "src_1");
});
