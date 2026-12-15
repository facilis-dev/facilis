import { analyzeDirectory } from "../src/node.ts";

const args = process.argv.slice(2).filter((argument) => argument !== "--");
/** Gate mode: the exit code carries the verdict, so CI can fail on an analyzer error. */
const gate = args.includes("--gate");
const root = args.find((argument) => !argument.startsWith("--"));
if (root === undefined) {
  console.error("usage: pnpm --filter @facilis.dev/analyze analyze -- <project-dir> [--gate]");
  process.exitCode = 1;
} else {
  const analysis = analyzeDirectory(root);
  const graph = analysis.graph;
  console.log(
    JSON.stringify(
      {
        revision: analysis.revision,
        files: analysis.files.length,
        routes: analysis.routes.length,
        tables: analysis.tables.length,
        relations: analysis.relations.length,
        pages: analysis.pages.filter((page) => page.calls.length > 0).length,
        graph: { nodes: graph.nodes.length, edges: graph.edges.length },
        diagnostics: analysis.diagnostics.length,
      },
      null,
      2,
    ),
  );
  if (gate) {
    const errors = analysis.diagnostics.filter((entry) => entry.severity === "error");
    for (const entry of errors) {
      const source = entry.source === null ? "<project>" : entry.source.file + ":" + entry.source.line;
      console.error(entry.severity + " " + entry.code + " " + source + " " + entry.message);
    }
    console.error("[analyze --gate] " + errors.length + " error(s)");
    if (errors.length > 0) process.exitCode = 1;
  }
}
