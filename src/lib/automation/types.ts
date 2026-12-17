/** Automation triggers and steps: shared by the editor (client) and the engine (server). */
import { z } from "zod";

const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 08:30");
const text = (max = 2000) => z.string().max(max).default("");

export const Trigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("manual") }),
  z.object({
    type: z.literal("schedule"),
    every: z.enum(["day", "weekday", "week", "hour"]),
    time: hm.default("08:00"),
    /** For "week": 0 = Sunday … 6 = Saturday. */
    day: z.number().int().min(0).max(6).default(1),
  }),
  z.object({
    type: z.literal("whatsapp.insight"),
    /** Empty: any watched group. */
    group: text(200),
    /** Empty: any kind. */
    kinds: z.array(z.enum(["task", "event", "info", "link", "money", "contact"])).default([]),
  }),
  z.object({ type: z.literal("file.added"), nameContains: text(100), source: z.enum(["any", "WHATSAPP", "MANUAL_UPLOAD", "CAMERA_SCAN", "SHARE_SHEET"]).default("any") }),
  z.object({ type: z.literal("task.created") }),
  z.object({ type: z.literal("task.completed") }),
  z.object({
    type: z.literal("page.row_changed"),
    databaseId: z.string().min(1, "Choose a database"),
    propId: z.string().min(1, "Choose a property"),
    /** Option id the property changes to; empty: any change. */
    value: text(40),
  }),
  z.object({ type: z.literal("webhook") }),
]);
export type Trigger = z.infer<typeof Trigger>;
export type TriggerType = Trigger["type"];

export const Step = z.discriminatedUnion("type", [
  z.object({ type: z.literal("filter"), field: text(200), op: z.enum(["contains", "not_contains", "equals", "not_empty", "is_empty"]), value: text(500) }),
  z.object({ type: z.literal("create_task"), title: z.string().min(1, "Give the task a title").max(500), notes: text(5000), due: text(40), priority: z.enum(["NONE", "LOW", "MEDIUM", "HIGH", "URGENT"]).default("NONE") }),
  z.object({ type: z.literal("create_event"), title: z.string().min(1, "Give the event a title").max(500), date: z.string().min(1, "Give the event a date").max(40), time: text(40), notes: text(5000) }),
  z.object({ type: z.literal("create_page"), parentId: z.string().max(40).default(""), title: z.string().min(1, "Give the page a title").max(500), body: text(20000) }),
  z.object({ type: z.literal("notify"), title: z.string().min(1, "Give the notification a title").max(300), body: text(1000), link: text(500) }),
  z.object({ type: z.literal("email_me"), subject: z.string().min(1, "Give the email a subject").max(300), body: text(20000) }),
  z.object({ type: z.literal("ai"), prompt: z.string().min(1, "Tell the AI what to do").max(4000) }),
  z.object({ type: z.literal("agenda") }),
  z.object({ type: z.literal("http"), method: z.enum(["GET", "POST"]).default("POST"), url: z.string().min(1, "Enter a URL").max(2000), body: text(20000) }),
]);
export type Step = z.infer<typeof Step>;
export type StepType = Step["type"];

export const RuleInput = z.object({
  name: z.string().trim().min(1, "Name the automation").max(120),
  enabled: z.boolean().default(true),
  trigger: Trigger,
  steps: z.array(Step).min(1, "Add at least one step").max(15),
});
export type RuleInput = z.infer<typeof RuleInput>;

export const triggerInfo: Record<TriggerType, { label: string; hint: string; fields: string[] }> = {
  manual: { label: "When I click Run", hint: "Runs only when you press Run now.", fields: ["now", "today"] },
  schedule: { label: "On a schedule", hint: "Every day, weekday, week or hour. Runs while Syncly is open (or by the server cron once deployed).", fields: ["now", "today"] },
  "whatsapp.insight": {
    label: "WhatsApp group finds something",
    hint: "When AI finds a deadline, event, link, payment, contact or announcement in a watched group.",
    fields: ["event.group", "event.kind", "event.title", "event.detail", "event.date", "event.time", "event.url", "event.sender", "event.link"],
  },
  "file.added": { label: "A file is added to My Files", hint: "Uploads, scans, WhatsApp media and shared files.", fields: ["event.name", "event.source", "event.type", "event.link"] },
  "task.created": { label: "A task is created", hint: "When you add a task yourself.", fields: ["event.title", "event.due", "event.link"] },
  "task.completed": { label: "A task is completed", hint: "When you mark a task done.", fields: ["event.title", "event.due", "event.link"] },
  "page.row_changed": { label: "A database row changes", hint: "When a row's Status or Select property changes, e.g. to Done.", fields: ["event.title", "event.database", "event.property", "event.value", "event.link"] },
  webhook: { label: "Another app calls a webhook", hint: "Any app or service (Zapier, IFTTT, GitHub, Google Forms scripts…) can POST JSON to this rule's secret URL.", fields: ["event.body", "event.<any JSON field>"] },
};

export const stepInfo: Record<StepType, { label: string; hint: string; outputs: string[] }> = {
  filter: { label: "Only continue if…", hint: "Stops this run unless the condition holds.", outputs: [] },
  create_task: { label: "Create a task", hint: "Due: leave empty, +N for N days from today, or a date like {{event.date}}.", outputs: ["task.id", "task.title", "task.link"] },
  create_event: { label: "Add a calendar event", hint: "Date: YYYY-MM-DD, +N, or {{event.date}}. Time optional (HH:MM).", outputs: ["calendar.id", "calendar.link"] },
  create_page: { label: "Create a page or database row", hint: "Leave the parent empty for a top-level page.", outputs: ["page.id", "page.link"] },
  notify: { label: "Notify me in Syncly", hint: "Shows in the bell and as a desktop notification if allowed.", outputs: [] },
  email_me: { label: "Email me", hint: "Sent to your account email. Needs email (SMTP) set up on the server.", outputs: [] },
  ai: { label: "Ask AI", hint: "Write an instruction using fields, e.g. Summarise {{event.detail}} in one line.", outputs: ["ai.text"] },
  agenda: { label: "Get today's agenda", hint: "Today's events, tasks due today and overdue tasks, as text.", outputs: ["agenda.text", "agenda.count"] },
  http: { label: "Call a URL (webhook)", hint: "Send data to Slack, Discord, Teams, Google Apps Script, Zapier, or any API.", outputs: ["http.status", "http.body"] },
};

export const defaultStep = (type: StepType): Step => {
  switch (type) {
    case "filter": return { type, field: "{{event.kind}}", op: "equals", value: "task" };
    case "create_task": return { type, title: "{{event.title}}", notes: "", due: "", priority: "NONE" };
    case "create_event": return { type, title: "{{event.title}}", date: "{{event.date}}", time: "{{event.time}}", notes: "" };
    case "create_page": return { type, parentId: "", title: "{{event.title}}", body: "" };
    case "notify": return { type, title: "{{event.title}}", body: "", link: "{{event.link}}" };
    case "email_me": return { type, subject: "Syncly: {{event.title}}", body: "" };
    case "ai": return { type, prompt: "" };
    case "agenda": return { type };
    case "http": return { type, method: "POST", url: "", body: '{"text": "{{event.title}}"}' };
  }
};

export const defaultTrigger = (type: TriggerType): Trigger => {
  switch (type) {
    case "schedule": return { type, every: "day", time: "08:00", day: 1 };
    case "whatsapp.insight": return { type, group: "", kinds: [] };
    case "file.added": return { type, nameContains: "", source: "any" };
    case "page.row_changed": return { type, databaseId: "", propId: "", value: "" };
    default: return { type } as Trigger;
  }
};

/** Ready-made automations to start from. */
export const TEMPLATES: { name: string; description: string; rule: RuleInput }[] = [
  {
    name: "WhatsApp deadlines → tasks",
    description: "Deadlines found in your watched groups become tasks with reminders.",
    rule: {
      name: "WhatsApp deadlines → tasks",
      enabled: true,
      trigger: { type: "whatsapp.insight", group: "", kinds: ["task"] },
      steps: [
        { type: "create_task", title: "{{event.title}}", notes: "{{event.detail}}\nFrom {{event.sender}} in {{event.group}}", due: "{{event.date}}", priority: "MEDIUM" },
        { type: "notify", title: "New deadline: {{event.title}}", body: "Added from {{event.group}}", link: "{{task.link}}" },
      ],
    },
  },
  {
    name: "WhatsApp exams & meetings → calendar",
    description: "Dated events in your groups go on your calendar.",
    rule: {
      name: "WhatsApp events → calendar",
      enabled: true,
      trigger: { type: "whatsapp.insight", group: "", kinds: ["event"] },
      steps: [
        { type: "filter", field: "{{event.date}}", op: "not_empty", value: "" },
        { type: "create_event", title: "{{event.title}}", date: "{{event.date}}", time: "{{event.time}}", notes: "{{event.detail}}\nFrom {{event.group}}" },
      ],
    },
  },
  {
    name: "Morning briefing",
    description: "Every day at 7:30: today's classes, meetings and due tasks, summarised by AI.",
    rule: {
      name: "Morning briefing",
      enabled: true,
      trigger: { type: "schedule", every: "day", time: "07:30", day: 1 },
      steps: [
        { type: "agenda" },
        { type: "ai", prompt: "Write a short, friendly morning briefing (max 5 bullet points) from this agenda. Mention anything overdue first.\n\n{{agenda.text}}" },
        { type: "notify", title: "Good morning ☀️", body: "{{ai.text}}", link: "/overview" },
      ],
    },
  },
  {
    name: "Useful links → reading list",
    description: "Links shared in your groups are saved to Knowledge.",
    rule: {
      name: "WhatsApp links → Knowledge",
      enabled: true,
      trigger: { type: "whatsapp.insight", group: "", kinds: ["link"] },
      steps: [{ type: "create_page", parentId: "", title: "{{event.title}}", body: "{{event.url}}\n\n{{event.detail}}\n\nShared by {{event.sender}} in {{event.group}}" }],
    },
  },
  {
    name: "Post to Slack / Discord / Teams",
    description: "Send something to a chat channel through its incoming-webhook URL.",
    rule: {
      name: "Announcements → team channel",
      enabled: false,
      trigger: { type: "whatsapp.insight", group: "", kinds: ["info"] },
      steps: [{ type: "http", method: "POST", url: "", body: '{"text": "📣 {{event.group}}: {{event.title}} — {{event.detail}}", "content": "📣 {{event.group}}: {{event.title}} — {{event.detail}}"}' }],
    },
  },
  {
    name: "Weekly review",
    description: "Every Friday evening, a reminder to review the week.",
    rule: {
      name: "Weekly review",
      enabled: true,
      trigger: { type: "schedule", every: "week", time: "18:00", day: 5 },
      steps: [{ type: "create_task", title: "Weekly review: plan next week", notes: "", due: "+0", priority: "MEDIUM" }],
    },
  },
  {
    name: "Receive from other apps",
    description: "Any app (Google Forms, GitHub, Zapier, IFTTT…) can send data in; it becomes a page.",
    rule: {
      name: "Webhook → page",
      enabled: true,
      trigger: { type: "webhook" },
      steps: [{ type: "create_page", parentId: "", title: "{{event.title}}", body: "{{event.body}}" }],
    },
  },
];
