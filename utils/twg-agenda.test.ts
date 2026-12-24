import { afterEach, beforeEach, expect, it } from "@jest/globals";
import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { type AddressInfo } from "node:net";

const pull = (number: number, more = {}) => ({
  number,
  title: `Change ${number}`,
  body: "Why it changes",
  url: `https://github.com/o/r/pull/${number}`,
  isDraft: false,
  additions: 2,
  deletions: 1,
  changedFiles: 1,
  author: { login: "ana", url: "https://github.com/ana" },
  ...more,
});
const reply = (text: string, stop_reason = "end_turn") => ({
  type: "message",
  role: "assistant",
  content: text ? [{ type: "text", text }] : [],
  stop_reason,
});

let server: Server;
let pages: object[][];
let issues: object[];
let discussions: object[];
let files: object[];
let claude: { status: number; body: object };
let prompts: any[];
let queries: any[];
let created: any[];
let createStatus: number;

beforeEach(async () => {
  pages = [[pull(1)]];
  issues = [];
  discussions = [];
  files = [{ status: "modified", filename: "schema/A.json", patch: "+new" }];
  claude = { status: 200, body: reply("It adds A.\n\n**To decide:** A?") };
  prompts = [];
  queries = [];
  created = [];
  createStatus = 200;
  server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = text ? JSON.parse(text) : {};
    const send = (value: object, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    if (request.url!.startsWith("/v1/messages")) {
      prompts.push(body);
      return send(claude.body, claude.status);
    }
    if (request.url!.includes("/files")) return send(files);
    if (body.query.includes("createDiscussion")) {
      created.push(body.variables.input);
      const discussion = { url: "https://github.com/o/r/discussions/9" };
      return send({ data: { createDiscussion: { discussion } } }, createStatus);
    }
    if (body.query.includes("pullRequests")) {
      queries.push(body.variables);
      const page = Number(body.variables.after ?? 0);
      const pageInfo = {
        hasNextPage: page + 1 < pages.length,
        endCursor: String(page + 1),
      };
      const pullRequests = { nodes: pages[page], pageInfo };
      return send({ data: { repository: { pullRequests } } });
    }
    if (body.query.includes("issues(")) {
      const page = { nodes: issues, pageInfo: { hasNextPage: false } };
      return send({ data: { repository: { issues: page } } });
    }
    const discussionCategories = { nodes: [{ id: "C1", slug: "general" }] };
    const repository = { id: "R1", discussionCategories };
    send({
      data: {
        repository: { ...repository, discussions: { nodes: discussions } },
      },
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
});
afterEach(() => new Promise((done) => server.close(done)));

function run(args: string[], env = {}) {
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const child = spawn(process.execPath, ["utils/twg-agenda.mjs", ...args], {
    env: {
      ...process.env,
      GITHUB_API_URL: url,
      GITHUB_REPOSITORY: "o/r",
      GITHUB_TOKEN: "test",
      GITHUB_STEP_SUMMARY: "",
      ANTHROPIC_BASE_URL: url,
      ANTHROPIC_API_KEY: "test",
      ...env,
    },
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  return new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (done) => child.on("close", (status) => done({ status, stdout, stderr }))
  );
}
const monday = ["--scheduled", "--today=2027-01-04"];

it.each([
  ["2026-12-28", undefined],
  ["2027-01-04", "2027-01-07"],
  ["2027-01-06", "2027-01-07"],
  ["2027-01-08", undefined],
  ["2027-01-11", undefined],
  ["2027-01-18", "2027-01-21"],
  ["2028-01-03", "2028-01-06"],
])("on schedule on %s, opens the agenda for %s", async (today, meeting) => {
  pages = [[]];
  const { status, stdout } = await run(["--scheduled", `--today=${today}`]);
  expect(status).toBe(0);
  expect(created.map(({ title }) => title)).toEqual(
    meeting ? [`${meeting} Technical Working Group Meeting`] : []
  );
  if (!meeting) expect(stdout).toBe(`No agenda is due on ${today}.\n`);
});

it("lists every page of labelled pull requests with their summaries", async () => {
  files.push({ filename: "docs/schema_markdown/A.md", patch: "+generated" });
  pages = [[pull(1)], [pull(2, { isDraft: true, author: null })]];
  const { status, stdout } = await run(monday);
  expect(status).toBe(0);
  expect(stdout).toBe("Opened https://github.com/o/r/discussions/9\n");
  expect(queries.map(({ label }) => label)).toEqual(["TWG:Vote", "TWG:Vote"]);
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({ repositoryId: "R1", categoryId: "C1" });
  const { body } = created[0];
  expect(body).toContain("**Thursday, January 7, 2027**");
  expect(body).toContain("1. Pull requests up for a vote (2)");
  expect(body).toContain(
    "### [#1](https://github.com/o/r/pull/1) Change 1\n\n" +
      "By [ana](https://github.com/ana) · +2 −1 in 1 file\n\n" +
      "It adds A.\n\n**To decide:** A?"
  );
  expect(body).toMatch(/Change 2\n\nBy a deleted account · .* · \*\*Draft\*\*/);
  const prompt = prompts[0].messages[0].content;
  expect(prompt).toContain("Why it changes");
  expect(prompt).toContain("+new");
  expect(prompt).not.toContain("+generated");
});

it("lists pull requests and issues without summaries when there is no key", async () => {
  const url = "https://github.com/o/r/issues/7";
  issues = [{ number: 7, title: "Ask @bob", url }];
  const { status, stderr } = await run(monday, { ANTHROPIC_API_KEY: "" });
  expect(status).toBe(0);
  expect(stderr).toContain("ANTHROPIC_API_KEY is not set");
  expect(prompts).toEqual([]);
  const { body } = created[0];
  expect(body).toContain("2. Issues up for a vote (1)");
  expect(body).toContain("[#1](https://github.com/o/r/pull/1) Change 1\n\nBy");
  expect(body).toContain("_This agenda has no summaries");
  expect(body).toContain(`- [#7](${url}) Ask @`);
  expect(body).not.toContain("@bob");
  expect(body).not.toContain("Claude wrote");
});

it("says so when nothing is up for a vote", async () => {
  pages = [[]];
  expect(await run(monday)).toMatchObject({ status: 0 });
  expect(prompts).toEqual([]);
  for (const kind of ["pull request", "issue"])
    expect(created[0].body).toContain(
      `No open ${kind} is labelled \`TWG:Vote\`.`
    );
});

it("opens nothing when the meeting already has a discussion", async () => {
  const title = "2027-01-07 Technical Working Group Meeting";
  discussions = [{ title, url: "https://github.com/o/r/discussions/8" }];
  const { status, stdout } = await run(monday);
  expect(status).toBe(0);
  expect(stdout).toContain("is already open: https://github.com/o/r/disc");
  expect([...prompts, ...created]).toEqual([]);
});

it("previews the agenda of a chosen date, or of the next Thursday", async () => {
  const chosen = await run(["--dry-run", "--meeting-date=2027-02-03"]);
  expect(chosen).toMatchObject({ status: 0 });
  expect(chosen.stdout).toMatch(/^2027-02-03 Technical[^]*It adds A\./);
  const next = await run(["--dry-run", "--today=2027-01-08"]);
  expect(next.stdout).toMatch(/^2027-01-14 Technical/);
  expect(created).toEqual([]);
});

it("keeps mentions, tags, images and links in untrusted text from working", async () => {
  pages = [[pull(1, { title: "@org/team <img src=x>" })]];
  claude.body = reply(
    "Ask @bob ![x](https://evil.example) [r]: //evil <!-- hidden"
  );
  await run(monday);
  const { body } = created[0];
  for (const active of [
    "@org",
    "@bob",
    "<img",
    "![x",
    "](https://evil",
    "[r]:",
    "<!--",
  ])
    expect(body).not.toContain(active);
  expect(body.replaceAll(String.fromCodePoint(0x200b), "")).toContain(
    "Ask @bob ![x](https://evil.example) [r]: //evil <!-- hidden"
  );
});

it.each([
  ["a refusal", reply("", "refusal")],
  ["a reply that was cut off", reply("It adds", "max_tokens")],
])("lists the pull request without a summary after %s", async (_, body) => {
  claude.body = body;
  const { status, stderr } = await run(monday);
  expect(status).toBe(0);
  expect(stderr).toContain("The model gave no summary");
  expect(created[0].body).toContain("_No summary is available.");
  expect(created[0].body).not.toContain("It adds");
});

it("tells the model and the readers when a diff was cut", async () => {
  files = [{ filename: "schema/A.json", patch: "+".repeat(300_001) }];
  await run(monday);
  expect(prompts[0].messages[0].content).toMatch(/ends early\. Say so\.$/);
  expect(created[0].body).toContain("only the start of a long diff");
});

it("fails and opens nothing on an API error or on a bad option", async () => {
  claude = { status: 401, body: { error: { message: "invalid x-api-key" } } };
  const badKey = await run(monday);
  expect(badKey.status).toBe(1);
  expect(badKey.stderr).toMatch(/Nothing was opened: .*invalid x-api-key/);

  const badDate = await run(["--meeting-date=2027-02-30"]);
  expect(badDate.status).toBe(1);
  expect(badDate.stderr).toContain('"2027-02-30" is not a date');

  const badCategory = await run([...monday, "--category=meetings"]);
  expect(badCategory.status).toBe(1);
  expect(badCategory.stderr).toContain('no discussion category "meetings"');
  expect(created).toEqual([]);
});

it("does not claim that nothing was opened when creating fails", async () => {
  createStatus = 502;
  const { status, stderr } = await run(monday);
  expect(status).toBe(1);
  expect(created).toHaveLength(1);
  expect(stderr).toContain("GitHub did not confirm that it was opened");
  expect(stderr).not.toContain("Nothing was opened");
});
