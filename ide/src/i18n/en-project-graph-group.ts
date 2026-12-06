// The project-graph feature-group strings (#194 follow-up), split from en-project-graph.ts because
// that catalogue sits at the 300-line limit. Spread into `en` in en.ts; keys stay flat.
export const projectGraphGroupEn = {
  "projectGraph.group.title": "Feature group",
  "projectGraph.group.label": "Group name",
  "projectGraph.group.placeholder": "e.g. auth",
  "projectGraph.group.apply": "Apply",
  "projectGraph.group.reset": "Automatic",
  "projectGraph.group.change": "Change group",
  "projectGraph.group.dialogHint":
    "Pick an existing group or type a new name. The map and the feature-group answers update immediately.",
  "projectGraph.group.dialogExisting": "Existing groups",
  "projectGraph.group.hint":
    "Pin this node to a group, or clear the field to let the rule decide again.",
  "projectGraph.group.reason.override": "Set manually.",
  "projectGraph.group.reason.routePath": "From the route path.",
  "projectGraph.group.reason.routeFile": "From the route file location.",
  "projectGraph.group.reason.pageCalls": "From the routes this page calls.",
  "projectGraph.group.reason.pageDirectory": "From the page folder under src/pages.",
  "projectGraph.group.reason.pagePath": "From the page path.",
  "projectGraph.group.reason.reference": "From the pages and routes that reference it.",
  "projectGraph.group.reason.framework": "A framework table, kept apart by default.",
  "projectGraph.group.reason.core": "No automatic rule matched.",
} as const;
