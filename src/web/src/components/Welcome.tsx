// The welcome for testers (#167). Every sentence describes what the app does;
// change it when that changes, and keep docs/about.md in step.
import { useEffect, useRef, useState } from 'react'
import { remember, welcomeHidden } from './welcomeChoice'

const REPOSITORY = 'https://github.com/jc9-duck/conceptchat'
const ABUSE_DETECTION = 'https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html'
/** A modal dialog: the browser keeps focus inside it and closes it on Escape. */
export function Welcome({ onClose }: { onClose: () => void }) {
  const [hide, setHide] = useState(welcomeHidden)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (dialog.current!.open) return
    dialog.current!.showModal()
    // Start at the top, not at the first link, which a small screen would scroll to.
    heading.current!.focus()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="welcome"
      aria-labelledby="welcome-title"
      onClose={() => {
        remember(hide)
        onClose()
      }}
    >
      <div className="welcome-text">
        <h2 id="welcome-title" ref={heading} tabIndex={-1}>
          Welcome to ConceptChat
        </h2>

        <h3>What this is</h3>
        <p>
          An open-source proof of concept: a ChatGPT- or Claude-style chat built on AWS serverless services. It is not a
          commercial product.
        </p>

        <h3>Why only open-weight models</h3>
        <p>
          Open-weight means the model itself can be downloaded. The closed models behind ChatGPT, Claude, and Gemini are
          not offered. Open-weight is not always open source: some licenses restrict how a model may be used, as the
          license for Google’s Gemma 3 does.
        </p>

        <h3>Why not every open model</h3>
        <p>
          Expensive models are left out to keep this demo’s cost down. No model is picked by hand: they are added
          automatically, from approved model families on Amazon Bedrock, if they are under a price limit and answer a
          short test. Their licenses have not been reviewed one by one.
        </p>

        <h3>What happens to your data</h3>
        <p>
          Zero Data Retention is on for every new conversation. While it is on, this app does not save your
          conversation: reloading, starting a new chat, or signing out discards it.
        </p>
        <p>
          Some things you save are kept even while Zero Data Retention is on, encrypted with a key for your account,
          until you delete them. These are the memories you add with <strong>Add to memory</strong> or under{' '}
          <strong>Memory</strong>, what you save under <strong>Instructions</strong> about you and how replies should be
          written, and your projects’ names and instructions. Memories and instructions are sent to the model with each
          message, so they add to its cost; a switch turns each off.
        </p>
        <p>
          Some things are still kept: your sign-in record (including your name, email address, and the address of your
          Google picture), request details such as times and error codes, and a count of chats. The website’s firewall
          also keeps a short sample of web requests, including IP addresses.
        </p>
        <p>
          Usage details, not your messages, may also be recorded even while it is on: who, when, which model, token
          counts, and estimated cost. The shield icon says what this copy records.
        </p>
        <p>
          Amazon Bedrock processes every message, and AWS may check it automatically for abuse. AWS does not list any
          model offered here among those whose prompts and replies it keeps for{' '}
          <a href={ABUSE_DETECTION} target="_blank" rel="noreferrer">
            abuse detection
          </a>
          , but it may store and review content flagged as possible child sexual abuse material.
        </p>
        <p>
          Some copies of ConceptChat offer tools, which are off until you turn them on. A tool call waits for your
          approval. Once you approve it, what the model asks for, which can include your words and your memories, is
          sent to that tool’s server, outside this app. That server has its own retention rules, and Zero Data Retention does not cover it.
        </p>
        <p>
          Some copies also offer web search, off until you turn it on. You approve each query before it is sent to AWS’s
          web search service. Zero Data Retention does not cover it, and AWS does not say how long it keeps a query.
          Website names in your message and in the results may be sent to Cloudflare and to domain registries, to check
          them. Web results may be wrong or hostile, and a link you can click is only one no check found against, not a safe one.
        </p>
        <p>
          If you turn Zero Data Retention off with its switch, the conversation is saved, including any tool calls and their results (for
          a web search, only the query and source links),
          encrypted with a key for your account. This is
          not end-to-end encryption: the server reads your messages, and whoever runs this copy of ConceptChat could change
          who has access. Turning it back on deletes the saved copy, after asking you.
        </p>
        <p>
          Unless whoever runs this copy has turned titles off, a model reads a newly saved chat’s first exchange once to
          give it a title, which uses one more chat.
        </p>

        <h3>Shared limits</h3>
        <p>
          Everyone shares one limit on chats: 100 a day and 2,000 a month (UTC), unless whoever runs this copy has
          changed it. Regenerated, stopped, and failed replies can count too, and each time you answer a tool request the
          reply uses one more chat.
        </p>

        <h3>Models can be wrong</h3>
        <p>Replies can be wrong or made up, even when they sound sure. Check anything that matters.</p>

        <p>
          <a href={REPOSITORY} target="_blank" rel="noreferrer">
            Read the code on GitHub
          </a>
        </p>
      </div>

      <div className="welcome-actions">
        <label className="welcome-hide">
          <input type="checkbox" checked={hide} onChange={(event) => setHide(event.target.checked)} />
          Don’t show again on this browser
        </label>
        <button type="button" className="button button-primary" onClick={() => dialog.current!.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
