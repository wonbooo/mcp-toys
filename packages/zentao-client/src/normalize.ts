import { asNumber, asString, idOf, isRecord, type Raw, truncate } from "./util.ts";

export function summarizeProduct(raw: Raw) {
  return {
    id: idOf(raw.id),
    name: asString(raw.name),
    code: asString(raw.code),
    status: asString(raw.status),
    type: asString(raw.type),
    program: asString(raw.programName) ?? asString(raw.program),
    owner: asString(raw.PO),
    qa: asString(raw.QD),
    totalBugs: asNumber(raw.totalBugs),
    openBugs: asNumber(raw.unresolvedBugs),
    totalStories: asNumber(raw.totalStories),
  };
}

export function summarizeProject(raw: Raw) {
  return {
    id: idOf(raw.id),
    name: asString(raw.name),
    code: asString(raw.code),
    status: asString(raw.status),
    model: asString(raw.model),
    begin: asString(raw.begin),
    end: asString(raw.end),
    progress: asNumber(raw.progress),
    owner: asString(raw.PM),
    po: asString(raw.PO),
    executions: asNumber(raw.executionCount),
    teamCount: asNumber(raw.teamCount),
  };
}

export function summarizeExecution(raw: Raw) {
  return {
    id: idOf(raw.id),
    name: asString(raw.name),
    project: idOf(raw.project),
    projectName: asString(raw.projectName),
    status: asString(raw.status),
    begin: asString(raw.begin),
    end: asString(raw.end),
    progress: asNumber(raw.progress),
    owner: asString(raw.PM),
    product: idOf(raw.product),
    productName: asString(raw.productName),
    delay: asNumber(raw.delay),
    estimate: asNumber(raw.totalEstimate),
    consumed: asNumber(raw.totalConsumed),
    left: asNumber(raw.totalLeft),
  };
}

export function summarizeTask(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.name) ?? asString(raw.title),
    status: asString(raw.status),
    subStatus: asString(raw.subStatus),
    pri: asNumber(raw.pri),
    assignedTo: asString(isRecord(raw.assignedTo) ? raw.assignedTo.account : raw.assignedTo),
    assignedToName: asString(raw.assignedToRealName),
    execution: idOf(raw.execution),
    project: idOf(raw.project),
    product: idOf(raw.product),
    storyTitle: asString(raw.storyTitle),
    estimate: asNumber(raw.estimate),
    consumed: asNumber(raw.consumed),
    left: asNumber(raw.left),
    progress: asNumber(raw.progress),
    finishedBy: asString(raw.finishedBy),
    finishedDate: asString(raw.finishedDate),
    deadline: asString(raw.deadline),
    openedBy: asString(raw.openedBy),
    openedDate: asString(raw.openedDate),
    lastEditedDate: asString(raw.lastEditedDate),
    url: entityUrl(webUrl, "task", id),
  };
}

export function summarizeBug(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    status: asString(raw.status),
    subStatus: asString(raw.subStatus),
    severity: asNumber(raw.severity),
    pri: asNumber(raw.pri),
    type: asString(raw.type),
    assignedTo: asString(isRecord(raw.assignedTo) ? raw.assignedTo.account : raw.assignedTo),
    openedBy: asString(raw.openedBy),
    product: idOf(raw.product),
    project: idOf(raw.project),
    execution: idOf(raw.execution),
    module: asString(raw.module),
    openedDate: asString(raw.openedDate),
    assignedDate: asString(raw.assignedDate),
    deadline: asString(raw.deadline),
    resolvedBy: asString(raw.resolvedBy),
    resolution: asString(raw.resolution),
    resolvedDate: asString(raw.resolvedDate),
    lastEditedDate: asString(raw.lastEditedDate),
    url: entityUrl(webUrl, "bug", id),
  };
}

export function detailTask(raw: Raw, actions: unknown, webUrl?: string) {
  return {
    ...summarizeTask(raw, webUrl),
    type: asString(raw.type),
    module: idOf(raw.module),
    story: idOf(raw.story),
    parent: idOf(raw.parent),
    estStarted: asString(raw.estStarted),
    realStarted: asString(raw.realStarted),
    desc: asString(raw.desc),
    closedBy: asString(raw.closedBy),
    closedDate: asString(raw.closedDate),
    closedReason: asString(raw.closedReason),
    canceledBy: asString(raw.canceledBy),
    canceledDate: asString(raw.canceledDate),
    actionsCount: Array.isArray(actions) ? actions.length : 0,
    recentActions: summarizeActions(actions),
  };
}

export function detailBug(raw: Raw, actions: unknown, webUrl?: string) {
  return {
    ...summarizeBug(raw, webUrl),
    steps: asString(raw.steps),
    os: asString(raw.os),
    browser: asString(raw.browser),
    openedBuild: Array.isArray(raw.openedBuild)
      ? raw.openedBuild.map((v) => (isRecord(v) ? v.id : v))
      : asString(raw.openedBuild),
    story: idOf(raw.story),
    task: idOf(raw.task),
    branch: idOf(raw.branch),
    project: idOf(raw.project),
    resolvedBuild: asString(raw.resolvedBuild),
    closedBy: asString(raw.closedBy),
    closedDate: asString(raw.closedDate),
    duplicateBug: asString(raw.duplicateBug),
    storyTitle: asString(raw.storyTitle),
    taskName: asString(raw.taskName),
    planName: asString(raw.planName),
    actionsCount: Array.isArray(actions) ? actions.length : 0,
    recentActions: summarizeActions(actions),
  };
}

export function summarizeActions(value: unknown, limit = 5) {
  if (!Array.isArray(value)) return [];
  return value.slice(-limit).map((item) => {
    const raw = isRecord(item) ? item : {};
    return {
      actor: asString(raw.actor),
      action: asString(raw.action),
      date: asString(raw.date),
      comment: truncate(asString(raw.comment), 500),
    };
  });
}

function entityUrl(
  webUrl: string | undefined,
  kind: "task" | "bug",
  id: number | string | undefined,
): string | undefined {
  if (!webUrl || id === undefined) return undefined;
  return `${webUrl}/${kind}-view-${id}.html`;
}
