/**
 * Resolving a router element's component names to project files.
 *
 * Split out of `screens.ts` so the screen facts and the layout-drift check read the same
 * binding walk (and the screen pass stays under the 300-line limit): `resolvePage` keeps the
 * `src/pages/` filter, while the drift check also needs the files outside it.
 */

import { walk } from "../ast/walk.ts";
import type { AstNode } from "../ast/node.ts";
import type { ModuleGraph } from "../module-graph.ts";
import { elementName } from "./jsx.ts";

/**
 * The project file a JSX component name resolves to, or null for a framework/external
 * component. Dotted names ("Layout.Page") resolve through their root binding, as the JSX
 * runtime does.
 */
export function componentFileOf(
  graph: ModuleGraph,
  originFile: string,
  name: string,
): string | null {
  const local = name.includes(".") ? name.slice(0, name.indexOf(".")) : name;
  const binding = graph.resolveBinding(originFile, local);
  if (binding === null) return null;
  return graph.file(binding.file)?.path ?? null;
}

/** Every project file a route element's component names resolve to, chrome included. */
export function routeElementFiles(
  graph: ModuleGraph,
  originFile: string,
  element: AstNode,
): string[] {
  const files = new Set<string>();
  walk(element, (node) => {
    if (node.type !== "JSXElement") return;
    const name = elementName(node);
    if (name === null || name[0] === name[0]?.toLowerCase()) return;
    const file = componentFileOf(graph, originFile, name);
    if (file !== null) files.add(file);
  });
  return [...files].toSorted((left, right) => left.localeCompare(right));
}
