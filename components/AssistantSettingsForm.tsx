"use client";

import { useState } from "react";
import { saveAssistantSettingsAction } from "@/app/actions";

type Mode = "commands" | "claude";

/** Mac copy only: free commands or Claude for the Q box; the Anthropic API key and model. */
export function AssistantSettingsForm({
  keySaved,
  model: savedModel,
  mode: savedMode,
}: {
  keySaved: boolean;
  model: "opus" | "haiku";
  mode: Mode;
}) {
  const [key, setKey] = useState("");
  const [model, setModel] = useState(savedModel);
  const [mode, setMode] = useState(savedMode);
  const [state, setState] = useState<{
    kind: "idle" | "saving" | "saved" | "error";
    text?: string;
  }>({ kind: "idle" });

  const save = async (
    fields: { apiKey?: string; model?: "opus" | "haiku"; mode?: Mode },
    done: string,
  ) => {
    setState({ kind: "saving" });
    const res = await saveAssistantSettingsAction(fields);
    if (!res.ok) {
      if (fields.model) setModel(savedModel);
      if (fields.mode) setMode(savedMode);
      return setState({ kind: "error", text: res.error });
    }
    if (fields.apiKey !== undefined)
      setMode(fields.apiKey.trim() ? "claude" : "commands");
    setKey("");
    setState({ kind: "saved", text: done });
  };

  return (
    <div className="local-settings">
      <fieldset className="field model-pick">
        <span>What the Q box uses</span>
        <label>
          <input
            type="radio"
            name="mode"
            checked={mode === "commands"}
            onChange={() => {
              setMode("commands");
              save({ mode: "commands" }, "Q uses the built-in commands.");
            }}
          />
          <b>Built-in commands</b>{" "}
          <span className="muted">
            · free · type &quot;help&quot; in the Q box for the list
          </span>
        </label>
        <label>
          <input
            type="radio"
            name="mode"
            checked={mode === "claude"}
            onChange={() => {
              setMode("claude");
              save(
                { mode: "claude" },
                keySaved
                  ? "Q uses Claude."
                  : "Q uses Claude once a key is saved below.",
              );
            }}
          />
          <b>Claude</b>{" "}
          <span className="muted">
            · understands plain requests · paid per request to Anthropic
          </span>
        </label>
      </fieldset>

      {mode === "claude" && (
        <>
          <label className="field">
            <span>
              Anthropic API key{" "}
              <em className="muted">{keySaved ? "(saved)" : "(none yet)"}</em>
            </span>
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="sk-ant-…"
              autoComplete="off"
              spellCheck={false}
            />
            <small className="muted">
              Sign in with Anthropic&apos;s command-line tool (
              <code>ant auth login</code> in Terminal), or create a key at
              console.anthropic.com › API keys and paste it here. Requests are
              billed to that Anthropic account.
            </small>
          </label>
          <div className="row-gap">
            <button
              className="btn primary"
              disabled={!key.trim() || state.kind === "saving"}
              onClick={() =>
                save({ apiKey: key }, "Key saved. Press Q to try it.")
              }
            >
              Save key
            </button>
            {keySaved && (
              <button
                className="btn"
                disabled={state.kind === "saving"}
                onClick={() => save({ apiKey: "" }, "Key removed.")}
              >
                Remove key
              </button>
            )}
          </div>

          <fieldset className="field model-pick">
            <span>Which Claude answers</span>
            <label>
              <input
                type="radio"
                name="model"
                checked={model === "opus"}
                onChange={() => {
                  setModel("opus");
                  save({ model: "opus" }, "Using Claude Opus 5.5.");
                }}
              />
              <b>Claude Opus 5.5</b>{" "}
              <span className="muted">
                · best at understanding loose requests · about 3¢ a request
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="model"
                checked={model === "haiku"}
                onChange={() => {
                  setModel("haiku");
                  save({ model: "haiku" }, "Using Claude Haiku 5.5.");
                }}
              />
              <b>Claude Haiku 5.5</b>{" "}
              <span className="muted">· quicker · well under 1¢ a request</span>
            </label>
          </fieldset>
        </>
      )}
      {state.kind === "saved" && <p className="ok-text">{state.text}</p>}
      {state.kind === "error" && <p className="editor-error">{state.text}</p>}
    </div>
  );
}
