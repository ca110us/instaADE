import { useState } from "react";
import { dismissNextStep, openNextStepApp, toErrorView } from "./api";
import AdeLogo from "./AdeLogo";
import { adeName } from "./ades";
import { copyText } from "./common";
import type { Run } from "./common";
import { Check, Copy } from "./icons";
import type { AdeId, AppState, NextStepView } from "./types";

/** What a next step says. `copy` is text the user types in the ADE, with its button's label. */
export interface StepText {
  title: string;
  steps: string[];
  note: string | null;
  copy: { label: string; text: string } | null;
}

/** The words of each ADE's next step, from the facts the back end sends. The labels are the
 * apps' own, as docs/ades.md names them. */
const TEXT: Partial<Record<AdeId, (step: NextStepView) => StepText>> = {
  orca: ({ alias }) => ({
    title: `Connect ${alias} in Orca`,
    steps: [
      "In Orca, open Settings, then SSH Hosts.",
      `Click Sync ~/.ssh/config. ${alias} then shows under From ~/.ssh/config.`,
      `Click Connect on ${alias}.`,
      `Once ${alias} shows as connected, click Add project and add /data/home on it.`,
    ],
    note: "Not listed after Sync? Open the ... menu next to Add host and choose Restore removed hosts.",
    copy: alias ? { label: "Copy host name", text: alias } : null,
  }),
  paseo: ({ alias, address }) => ({
    title: `Add ${alias} in Paseo`,
    steps: [
      "Finish or skip Paseo's setup if it shows one.",
      "In Paseo, open Settings, click Switch host, then Add host and Remote SSH.",
      `Enter ${address} as the SSH host and click Connect.`,
    ],
    note: "Paseo keeps the host, so you add it once.",
    copy: address ? { label: "Copy address", text: address } : null,
  }),
  // The SSH address holds a token, so the UI never shows it or copies it. The row's button
  // says Connect in Paradev mode; the menu and the details say Install Paradev.
  paradev: () => ({
    title: "Set up the host in Paradev",
    steps: [
      "In Paradev, click Set up a host over SSH.",
      "Paste the SSH address InstaADE copied. It leaves the clipboard after a minute.",
      "Once Paradev shows the host, click Connect or Install Paradev on this sandbox again.",
    ],
    note: "Clipboard empty? Connect or Install Paradev copies the address again.",
    copy: null,
  }),
};

export const stepText = (step: NextStepView): StepText | null => TEXT[step.ade]?.(step) ?? null;

/** Finds a step's block on the screen, such as to scroll a new one into view. */
export const stepKey = (step: NextStepView) => `${step.sandboxId}:${step.ade}`;

function NextStep({ step, text, app, run }: { step: NextStepView; text: StepText; app: string; run: Run }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = (value: string) => {
    setError(null);
    copyText(Promise.resolve(value)).then(
      () => setCopied(true),
      (e) => {
        setCopied(false);
        setError(toErrorView(e).message);
      },
    );
  };
  return (
    <section className="warn-card next-step" aria-label={text.title} data-next-step={stepKey(step)}>
      <div className="warn-head">
        <AdeLogo ade={step.ade} decorative />
        <h3 className="next-step-title strong">{text.title}</h3>
      </div>
      <ol className="dialog-steps">
        {text.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {text.note && <p className="small muted">{text.note}</p>}
      {error && (
        <p className="small red" role="alert">
          {error}
        </p>
      )}
      <div className="warn-buttons">
        {text.copy && (
          // "Copy" alone keeps the block's buttons on one row; the label names what it copies.
          <button className="btn sm" title={text.copy.text} aria-label={copied ? "Copied" : text.copy.label} onClick={() => copy(text.copy!.text)}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy"}
          </button>
        )}
        {/* An Install leaves an app that runs where it is: this brings it to the front. */}
        <button className="btn sm" onClick={() => void run(() => openNextStepApp(step.ade))}>
          Open {app}
        </button>
        <button className="btn sm primary" onClick={() => void run(() => dismissNextStep(step.sandboxId, step.ade))}>
          Done
        </button>
      </div>
    </section>
  );
}

/** What the user does next in an ADE's app for sandbox `id`, one block per ADE, until Done. */
export default function NextSteps({ state, id, run }: { state: AppState; id: string; run: Run }) {
  const steps = state.nextSteps.flatMap((step) => {
    const text = step.sandboxId === id ? stepText(step) : null;
    return text ? [{ step, text }] : [];
  });
  if (!steps.length) return null;
  return (
    <div className="next-steps">
      {steps.map(({ step, text }) => (
        <NextStep key={step.ade} step={step} text={text} app={adeName(state, step.ade)} run={run} />
      ))}
    </div>
  );
}
