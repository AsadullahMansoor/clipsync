import { _electron as electron, chromium } from "playwright-core";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const mock = process.argv.includes("--mock");
const binary = process.env.CLIPSYNC_BINARY;
const app = mock
  ? await chromium.launch({
      channel: "chrome",
      args: ["--allow-file-access-from-files"],
    })
  : await electron.launch({
      executablePath: binary,
      args: [
        ...(binary ? [] : ["."]),
        "--user-data-dir=" + mkdtempSync(join(tmpdir(), "clipsync-")),
      ],
    });
try {
  const page = mock
    ? await app.newPage({ viewport: { width: 1320, height: 780 } })
    : await app.firstWindow();
  page.on("pageerror", console.error);
  page.setDefaultTimeout(8000);
  if (mock) {
    await page.addInitScript(() => {
      let clips = [];
      window.clips = {
        read: () => ({ clips, enabled: false, shortcut: true }),
        listen: () => () => {},
        save: (c) => {
          c.id = c.id || clips.length + 1;
          clips = [
            { ...c, updated: Date.now() },
            ...clips.filter((x) => x.id !== c.id),
          ];
          return c.id;
        },
        remove: (id) => {
          clips = clips.filter((x) => x.id !== id);
        },
      };
    });
    await page.goto(pathToFileURL(join(process.cwd(), "dist/index.html")).href);
  }
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Load example clips");
  await page.locator("h1").getByText("Fetch with timeout").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: "docs/library.png" });
  await click("New clip");
  await page.locator("form input").first().fill("Project test");
  await page.locator("form input").last().fill("Backend, Frontend");
  await page.locator("textarea").fill("test content");
  await click("Save clip");
  await page.locator("h1").getByText("Project test").waitFor();
  await page.locator(".search input").fill("projet test");
  await page.locator(".item").first().click();
  await click("Edit");
  await page.locator("form input").first().fill("Revised");
  await click("Save clip");
  await page.locator("h1").getByText("Revised").waitFor();
  for (const space of ["Backend", "Frontend"]) {
    await page.locator("nav button").filter({ hasText: space }).click();
    await page.locator("h1").getByText("Revised").waitFor();
  }
  await click("Pin");
  await page.getByTitle("Unpin", { exact: true }).waitFor();
  await page.getByTitle("Delete").click();
  await page.locator("form .primary").click();
  await page.locator(".veil").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".item").count(), 9);
  if (!mock && process.env.GITHUB_ACTIONS) {
    await click("Capture off");
    await click("Enable capture");
    await page.getByText("Capturing", { exact: true }).waitFor();
    await app.evaluate(
      async ({ clipboard }) => await clipboard.writeText("Clipboard test 42"),
    );
    await page.locator(".item b").getByText("Clipboard test 42").waitFor();
    await click("Capturing");
    await page.locator(".item b").getByText("Undo last commit").click();
    await click("Copy");
    await page.getByText("Copied", { exact: true }).waitFor();
    assert.equal(
      await app.evaluate(async ({ clipboard }) => await clipboard.readText()),
      "git reset --soft HEAD~1",
    );
  }
  console.log("Clip lifecycle passed");
} finally {
  await app.close();
}
