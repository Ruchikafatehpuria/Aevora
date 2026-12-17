import Link from "next/link";
import { CheckCircle2, CircleDashed, Clock, ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { aiConfigured } from "@/lib/ai/providers";
import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const metadata = { title: "Connections" };

type Status = "on" | "ready" | "setup" | "planned";
type Conn = { name: string; emoji: string; status: Status; what: string; how: React.ReactNode; limits?: string; href?: string };

const badge: Record<Status, { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  on: { label: "Connected", cls: "bg-success-soft text-success", icon: CheckCircle2 },
  ready: { label: "Works now", cls: "bg-primary-soft text-primary", icon: CheckCircle2 },
  setup: { label: "Needs setup", cls: "bg-warning-soft text-warning", icon: CircleDashed },
  planned: { label: "Coming next", cls: "bg-surface-2 text-ink-3", icon: Clock },
};

export default async function ConnectionsPage() {
  const user = await requireUser();
  const [groups, watched, hooks] = await Promise.all([
    db.whatsappGroup.count({ where: { userId: user.id } }),
    db.whatsappGroup.count({ where: { userId: user.id, watched: true } }),
    db.automationRule.count({ where: { userId: user.id, hookToken: { not: null } } }),
  ]);
  const smtp = !!process.env.SMTP_HOST;
  const online = !!process.env.APP_URL && !process.env.APP_URL.includes("localhost");

  const conns: { section: string; items: Conn[] }[] = [
    {
      section: "Working now",
      items: [
        {
          name: "WhatsApp groups",
          emoji: "💬",
          status: watched ? "on" : "ready",
          what: `AI reads the groups you watch and pulls out deadlines, exams, meetings, links, payments and announcements.${groups ? ` ${groups} chat${groups === 1 ? "" : "s"} imported, ${watched} watched.` : ""}`,
          how: <>Export a group from WhatsApp (Export chat → Without media), share it to Syncly, then switch on <b>Watch</b>.</>,
          limits: "WhatsApp lets no app read chats directly, so Syncly reads the exports you share. Nothing touches your WhatsApp account.",
          href: "/whatsapp",
        },
        {
          name: "Any app, by webhook",
          emoji: "🔗",
          status: hooks ? "on" : "ready",
          what: "Other apps send data into Syncly (a webhook trigger), and Syncly sends data out to them (a “Call a URL” step). Works with Zapier, Make, IFTTT, Google Apps Script, GitHub webhooks, Google Forms and any API.",
          how: <>Create an automation with <b>Another app calls a webhook</b> to get a secret URL, or add a <b>Call a URL</b> step.</>,
          limits: online ? undefined : "Apps on the internet can reach your webhook URL once Syncly is deployed online. Sending out works already.",
          href: "/automation/new",
        },
        {
          name: "Slack, Discord, Microsoft Teams, Google Chat",
          emoji: "📣",
          status: "ready",
          what: "Post reminders, WhatsApp announcements and daily briefings to a channel.",
          how: <>In the channel, create an <b>incoming webhook</b> (Slack: Apps → Incoming Webhooks; Discord: Channel settings → Integrations → Webhooks; Teams: Workflows → “Post to a channel when a webhook request is received”). Paste the URL into a <b>Call a URL</b> step.</>,
          href: "/automation",
        },
        {
          name: "Email",
          emoji: "✉️",
          status: smtp ? "on" : "setup",
          what: "“Email me” steps in automations, and account emails.",
          how: smtp ? <>Email sending is set up on the server.</> : <>Add SMTP settings to the server (a free Brevo account gives 300 emails a day). Until then, emails are printed to the server log.</>,
        },
        {
          name: "AI",
          emoji: "✨",
          status: aiConfigured() ? "on" : "setup",
          what: "Reads WhatsApp groups, finds tasks in files and pages, runs “Ask AI” automation steps and the assistant.",
          how: aiConfigured() ? <>An AI provider is configured.</> : <>Add a free Gemini or Groq API key to the server.</>,
        },
      ],
    },
    {
      section: "Coming next (each needs a free developer app you create once)",
      items: [
        { name: "GitHub", emoji: "🐙", status: "planned", what: "Sign in with GitHub; issues and pull requests assigned to you become tasks; create issues from Syncly.", how: <>Until then: point a GitHub repository webhook (Settings → Webhooks) at a Syncly webhook automation once deployed.</> },
        { name: "Google: Gmail, Calendar, Drive", emoji: "🟢", status: "planned", what: "Important emails into tasks, two-way calendar sync, Drive files into My Files.", how: <>Needs a Google Cloud project (free). Google allows up to 100 users before it reviews the app.</> },
        { name: "Microsoft 365: Outlook, OneDrive, Teams", emoji: "🟦", status: "planned", what: "Mail, calendar and files from college or office Microsoft accounts.", how: <>Needs a free Azure app registration.</>, limits: "College and office accounts may need your IT admin to approve the app." },
        { name: "Telegram bot", emoji: "✈️", status: "planned", what: "Message a Syncly bot to add tasks or ask the AI; get reminders in Telegram.", how: <>Free and quick to set up with @BotFather. Needs Syncly online.</> },
        { name: "WhatsApp: forward to Syncly", emoji: "📲", status: "planned", what: "Syncly gets its own WhatsApp number: forward any message to it and it saves the deadline, event or note.", how: <>Uses WhatsApp’s official Cloud API (free test number). Needs Syncly online and a Meta developer account.</> },
        { name: "Notion", emoji: "📓", status: "planned", what: "Import Notion pages into Knowledge.", how: <>Needs a free Notion integration.</> },
        { name: "LinkedIn", emoji: "💼", status: "planned", what: "Sign in with LinkedIn and post to your own profile.", how: <>Needs a LinkedIn developer app.</>, limits: "LinkedIn doesn’t let apps read your connections, messages, jobs or feed; only approved partners get those." },
      ],
    },
  ];

  return (
    <>
      <PageHeader title="Connections" description="What Syncly can connect to today, how to set each one up, and what each service allows." />
      <div className="space-y-8">
        {conns.map((s) => (
          <section key={s.section}>
            <h2 className="mb-3 text-sm font-semibold text-ink">{s.section}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {s.items.map((c) => {
                const b = badge[c.status];
                return (
                  <Card key={c.name} className="flex flex-col p-4">
                    <div className="flex items-start gap-3">
                      <span className="text-2xl leading-none" aria-hidden>{c.emoji}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-ink">{c.name}</p>
                          <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium", b.cls)}><b.icon className="h-3 w-3" /> {b.label}</span>
                        </div>
                        <p className="mt-1 text-sm text-ink-2">{c.what}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-sm text-ink-2"><span className="font-medium text-ink">How: </span>{c.how}</p>
                    {c.limits && <p className="mt-2 text-xs text-ink-3">{c.limits}</p>}
                    {c.href && (
                      <Link href={c.href} className="mt-3 inline-flex items-center gap-1 self-start text-sm font-medium text-primary hover:underline">
                        Open <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
