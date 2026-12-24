import { asNumber, asString, idOf, isRecord, type Raw, truncate } from "zentao-client";

export type EntityKind =
  | "task"
  | "bug"
  | "story"
  | "product"
  | "project"
  | "execution"
  | "testcase"
  | "testtask"
  | "build"
  | "release"
  | "productplan"
  | "user"
  | "todo"
  | "program"
  | "epic"
  | "requirement"
  | "feedback"
  | "ticket"
  | "doc"
  | "issue"
  | "risk"
  | "testsuite"
  | "meeting";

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

export function summarizeProject(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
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
    url: entityUrl(webUrl, "project", id),
  };
}

export function summarizeExecution(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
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
    url: entityUrl(webUrl, "execution", id),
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
    assignedTo: accountOf(raw.assignedTo),
    assignedToName: asString(raw.assignedToRealName),
    execution: idOf(raw.execution),
    project: idOf(raw.project),
    product: idOf(raw.product),
    storyTitle: asString(raw.storyTitle),
    estimate: asNumber(raw.estimate),
    consumed: asNumber(raw.consumed),
    left: asNumber(raw.left),
    progress: asNumber(raw.progress),
    deadline: asString(raw.deadline),
    openedBy: accountOf(raw.openedBy),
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
    assignedTo: accountOf(raw.assignedTo),
    openedBy: accountOf(raw.openedBy),
    product: idOf(raw.product),
    project: idOf(raw.project),
    execution: idOf(raw.execution),
    module: asString(raw.module),
    openedDate: asString(raw.openedDate),
    assignedDate: asString(raw.assignedDate),
    deadline: asString(raw.deadline),
    resolvedBy: accountOf(raw.resolvedBy),
    resolution: asString(raw.resolution),
    resolvedDate: asString(raw.resolvedDate),
    lastEditedDate: asString(raw.lastEditedDate),
    url: entityUrl(webUrl, "bug", id),
  };
}

export function summarizeStory(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    status: asString(raw.status),
    stage: asString(raw.stage),
    pri: asNumber(raw.pri),
    category: asString(raw.category),
    assignedTo: accountOf(raw.assignedTo),
    openedBy: accountOf(raw.openedBy),
    product: idOf(raw.product),
    module: idOf(raw.module) ?? asString(raw.module),
    plan: idOf(raw.plan) ?? asString(raw.plan),
    estimate: asNumber(raw.estimate),
    openedDate: asString(raw.openedDate),
    url: entityUrl(webUrl, "story", id),
  };
}

export function summarizePlan(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title) ?? asString(raw.name),
    status: asString(raw.status),
    product: idOf(raw.product),
    begin: asString(raw.begin),
    end: asString(raw.end),
    desc: asString(raw.desc),
    url: entityUrl(webUrl, "productplan", id),
  };
}

export function summarizeRelease(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    status: asString(raw.status),
    product: idOf(raw.product),
    project: idOf(raw.project),
    build: idOf(raw.build) ?? asString(raw.build),
    date: asString(raw.date),
    desc: asString(raw.desc),
    url: entityUrl(webUrl, "release", id),
  };
}

export function summarizeBuild(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    product: idOf(raw.product),
    project: idOf(raw.project),
    execution: idOf(raw.execution),
    builder: accountOf(raw.builder),
    date: asString(raw.date),
    scmPath: asString(raw.scmPath),
    filePath: asString(raw.filePath),
    url: entityUrl(webUrl, "build", id),
  };
}

export function summarizeTestcase(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    status: asString(raw.status),
    type: asString(raw.type),
    pri: asNumber(raw.pri),
    product: idOf(raw.product),
    module: idOf(raw.module),
    story: idOf(raw.story),
    openedBy: accountOf(raw.openedBy),
    lastRunner: accountOf(raw.lastRunner),
    lastRunResult: asString(raw.lastRunResult),
    url: entityUrl(webUrl, "testcase", id),
  };
}

export function summarizeTesttask(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    status: asString(raw.status),
    product: idOf(raw.product),
    project: idOf(raw.project),
    execution: idOf(raw.execution),
    build: idOf(raw.build),
    owner: accountOf(raw.owner),
    begin: asString(raw.begin),
    end: asString(raw.end),
    url: entityUrl(webUrl, "testtask", id),
  };
}

export function summarizeUser(raw: Raw) {
  return {
    id: idOf(raw.id),
    account: asString(raw.account),
    realname: asString(raw.realname),
    role: asString(raw.role) ?? (isRecord(raw.role) ? asString(raw.role.name) : undefined),
    dept: idOf(raw.dept),
    email: asString(raw.email),
    mobile: asString(raw.mobile),
    type: asString(raw.type),
  };
}

export function summarizeProgram(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    status: asString(raw.status),
    begin: asString(raw.begin),
    end: asString(raw.end),
    owner: accountOf(raw.PM),
    desc: asString(raw.desc),
    url: entityUrl(webUrl, "program", id),
  };
}

export function summarizeEpic(raw: Raw, webUrl?: string) {
  return { ...summarizeStory(raw, webUrl), url: entityUrl(webUrl, "epic", idOf(raw.id)) };
}

export function summarizeRequirement(raw: Raw, webUrl?: string) {
  return { ...summarizeStory(raw, webUrl), url: entityUrl(webUrl, "requirement", idOf(raw.id)) };
}

export function summarizeFeedback(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    status: asString(raw.status),
    type: asString(raw.type),
    product: idOf(raw.product),
    assignedTo: accountOf(raw.assignedTo),
    openedBy: accountOf(raw.openedBy),
    url: entityUrl(webUrl, "feedback", id),
  };
}

export function summarizeTicket(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    status: asString(raw.status),
    type: asString(raw.type),
    product: idOf(raw.product),
    assignedTo: accountOf(raw.assignedTo),
    url: entityUrl(webUrl, "ticket", id),
  };
}

export function summarizeSystem(raw: Raw) {
  return {
    id: idOf(raw.id),
    name: asString(raw.name),
    product: idOf(raw.product),
    integrated: raw.integrated,
    desc: asString(raw.desc),
  };
}

export function summarizeIssue(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    type: asString(raw.type),
    status: asString(raw.status),
    severity: asString(raw.severity) ?? asNumber(raw.severity),
    pri: asString(raw.pri) ?? asNumber(raw.pri),
    assignedTo: accountOf(raw.assignedTo),
    project: idOf(raw.project),
    url: entityUrl(webUrl, "issue", id),
  };
}

export function summarizeRisk(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    status: asString(raw.status),
    category: asString(raw.category),
    pri: asString(raw.pri),
    assignedTo: accountOf(raw.assignedTo),
    project: idOf(raw.project),
    url: entityUrl(webUrl, "risk", id),
  };
}

export function summarizeTestsuite(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    type: asString(raw.type),
    product: idOf(raw.product),
    desc: asString(raw.desc),
    url: entityUrl(webUrl, "testsuite", id),
  };
}

export function summarizeMeeting(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name) ?? asString(raw.title),
    status: asString(raw.status),
    project: idOf(raw.project),
    begin: asString(raw.begin) ?? asString(raw.date),
    url: entityUrl(webUrl, "meeting", id),
  };
}

export function summarizeDepartment(raw: Raw) {
  return {
    id: idOf(raw.id),
    name: asString(raw.name),
    parent: idOf(raw.parent),
    manager: accountOf(raw.manager),
  };
}

export function summarizeDoc(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    title: asString(raw.title),
    lib: idOf(raw.lib),
    type: asString(raw.type),
    status: asString(raw.status),
    addedBy: accountOf(raw.addedBy),
    url: entityUrl(webUrl, "doc", id),
  };
}

export function summarizeTodo(raw: Raw, webUrl?: string) {
  const id = idOf(raw.id);
  return {
    id,
    name: asString(raw.name),
    status: asString(raw.status),
    type: asString(raw.type),
    pri: asNumber(raw.pri),
    account: accountOf(raw.account),
    date: asString(raw.date),
    begin: asString(raw.begin),
    end: asString(raw.end),
    url: entityUrl(webUrl, "todo", id),
  };
}

export function detailTask(raw: Raw, actions: unknown, webUrl?: string) {
  return {
    ...summarizeTask(raw, webUrl),
    desc: asString(raw.desc),
    closedBy: accountOf(raw.closedBy),
    closedDate: asString(raw.closedDate),
    closedReason: asString(raw.closedReason),
    canceledBy: accountOf(raw.canceledBy),
    canceledDate: asString(raw.canceledDate),
    files: summarizeFiles(raw.files),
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
    openedBuild: asString(raw.openedBuild),
    resolvedBuild: asString(raw.resolvedBuild),
    closedBy: accountOf(raw.closedBy),
    closedDate: asString(raw.closedDate),
    duplicateBug: asString(raw.duplicateBug),
    storyTitle: asString(raw.storyTitle),
    taskName: asString(raw.taskName),
    planName: asString(raw.planName),
    files: summarizeFiles(raw.files),
    actionsCount: Array.isArray(actions) ? actions.length : 0,
    recentActions: summarizeActions(actions),
  };
}

export function detailStory(raw: Raw, actions: unknown, webUrl?: string) {
  return {
    ...summarizeStory(raw, webUrl),
    spec: asString(raw.spec),
    verify: asString(raw.verify),
    source: asString(raw.source),
    files: summarizeFiles(raw.files),
    actionsCount: Array.isArray(actions) ? actions.length : 0,
    recentActions: summarizeActions(actions, 20),
  };
}

export function summarizeActions(value: unknown, limit = 5) {
  if (!Array.isArray(value)) return [];
  return value.slice(-limit).map((item) => {
    const raw = isRecord(item) ? item : {};
    return {
      id: idOf(raw.id),
      actor: accountOf(raw.actor),
      action: asString(raw.action),
      date: asString(raw.date),
      comment: truncate(asString(raw.comment), 2000),
    };
  });
}

export function commentsOf(actions: unknown) {
  if (!Array.isArray(actions)) return [];
  return actions
    .map((item) => {
      const raw = isRecord(item) ? item : {};
      return {
        id: idOf(raw.id),
        actor: accountOf(raw.actor),
        action: asString(raw.action),
        date: asString(raw.date),
        comment: asString(raw.comment),
      };
    })
    .filter((item) => item.comment);
}

export function summarizeFiles(value: unknown) {
  const items = Array.isArray(value) ? value : isRecord(value) ? Object.values(value) : [];
  return items.filter(isRecord).map((raw) => ({
    id: idOf(raw.id),
    title: asString(raw.title) ?? asString(raw.name) ?? asString(raw.filename),
    extension: asString(raw.extension),
    size: asNumber(raw.size),
    objectType: asString(raw.objectType),
    objectID: idOf(raw.objectID),
  }));
}

export function entityUrl(
  webUrl: string | undefined,
  kind: EntityKind,
  id: number | string | undefined,
): string | undefined {
  if (!webUrl || id === undefined) return undefined;
  return `${webUrl}/${kind}-view-${id}.html`;
}

function accountOf(value: unknown): string | undefined {
  if (isRecord(value)) return asString(value.account) ?? asString(value.realname);
  return asString(value);
}
