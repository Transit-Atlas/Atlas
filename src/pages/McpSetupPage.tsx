import { useEffect } from 'react';
/**
 * CIV-4287: the help page with each AI app's steps for adding the Atlas Studio MCP (dev server only, linked from the MCP
 * page's Connect section). The words are in shared/mcpDocsCopy.ts (MCP_SETUP); the layout is the shared docs layout.
 */
import CodeBlock from '../components/ui/CodeBlock';
import McpPageLayout from './McpPageLayout';
import { PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle, SectionTitle } from '../components/ui/PageTitle';
import { MCP_SETUP as S, mcpSetupApps } from '../../shared/mcpDocsCopy';
import { MCP_TEST_TALLY, supportedAiApps } from '../../shared/mcpTestTally';

type SetupApp = ReturnType<typeof mcpSetupApps>[number];
import { MCP_SETUP_PATH } from '../../shared/rules/paths';
import { tabTitle } from '../../shared/pageNames';

const PARAGRAPH = PAGE_LEAD;
const STEPS = 'mt-4 list-decimal space-y-2 pl-5 text-sm leading-6 text-[var(--text-muted)]';
const sectionId = (app: SetupApp) => `setup-${app.id}`;
// CIV-4494 (Ryan: "this page is not complete"): every app the test tally lists has been tested, so each gets its steps
// (CIV-4287: "once we test them"); naming an app elsewhere still waits on the bar (appsForStudioPage).
const APPS = mcpSetupApps(supportedAiApps(MCP_TEST_TALLY.apps));
const STEPS_ID = 'setup-steps';
// Ryan, on the Invite section: "we dont need this rlly do we": it went (links are made on Generate).
const CONTENTS = [{ id: STEPS_ID, label: S.stepsHeading }, ...APPS.map(app => ({ id: sectionId(app), label: app.name }))];

function AppSteps({ app }: { app: SetupApp }) {
  const id = sectionId(app);
  return (
    <section className="mt-12" aria-labelledby={id}>
      <SectionTitle id={id}>{app.name}</SectionTitle>
      {app.who && <p className={PARAGRAPH}>{app.who}</p>}
      <ol className={STEPS}>
        {app.steps.map(step => <li key={step.text}>{step.text}{'code' in step && step.code && <CodeBlock text={step.code} />}</li>)}
      </ol>
    </section>
  );
}

export default function McpSetupPage() {
  useEffect(() => { document.title = tabTitle(S.title); }, []);
  return (
    <McpPageLayout page={MCP_SETUP_PATH} title={S.contentsTitle} items={CONTENTS}>
      <PageTitle>{S.title}</PageTitle>
      <p className={PARAGRAPH}>{S.purpose}</p>
      <section className="mt-12" aria-labelledby={STEPS_ID}>
        <SectionTitle id={STEPS_ID}>{S.stepsHeading}</SectionTitle>
        <p className={PARAGRAPH}>{S.intro}</p>
        <p className={PARAGRAPH}>{S.keepPrivate}</p>
      </section>
      {APPS.map(app => <AppSteps key={app.id} app={app} />)}
    </McpPageLayout>
  );
}
