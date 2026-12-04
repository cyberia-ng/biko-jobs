import { useContext, useState } from "react";
import { Page } from "../components/page.tsx";
import { AppContext } from "../context.ts";
import { type Error, type State } from "../service-state/state.ts";
import type { Effect } from "../service-state/effects.ts";
import inspect from "object-inspect";
import { Spinner } from "../components/blob-loader.tsx";
import { TimeAgo } from "../components/time-ago.tsx";

export function Errors() {
  const { state } = useContext(AppContext);
  return (
    <Page>
      <ErrorsInner outbox={state.outbox} errors={state.errors} />
    </Page>
  );
}

function ErrorsInner({ outbox, errors }: { outbox: State["outbox"]; errors: State["errors"] }) {
  return (
    <>
      <h3>In-progress effects</h3>
      {outbox.map(({ key, effect }) => (
        <Effect key={key} effect={effect} />
      ))}
      <hr />
      <h3>Errors</h3>
      {errors.map((error) => (
        <ErrorDisplay error={error} key={error.uuid} />
      ))}
    </>
  );
}

function Effect({ effect }: { effect: Effect }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-2">
      <a
        href="#"
        className="plain-link"
        onClick={(e) => {
          e.preventDefault();
          setExpanded(!expanded);
        }}
      >
        <div
          className={`bg-info-subtle text-info-emphasis p-2 ${expanded ? "rounded-top" : "rounded"}`}
        >
          <div className="d-flex align-items-center">
            <i className={`bi bi-caret-${expanded ? "down" : "right"}-fill me-2`} />
            <div className="flex-grow-1">{effect.type}</div>
            <Spinner small />
          </div>
        </div>
      </a>
      {expanded && (
        <div className="fs-6 p-2 border-bottom border-start border-end rounded-bottom">
          <pre>
            {inspect(effect, {
              breakLength: 20,
              maxCollectionLength: 8,
              customInspect: true,
            } as any)}
          </pre>
        </div>
      )}
    </div>
  );
}

function ErrorDisplay({ error }: { error: Error }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="mt-2">
      <a
        href="#"
        className="plain-link"
        onClick={(e) => {
          e.preventDefault();
          setExpanded(!expanded);
        }}
      >
        <div
          className={`bg-danger-subtle text-danger-emphasis p-2 ${expanded ? "rounded-top" : "rounded"}`}
        >
          <div className="d-flex align-items-center">
            <i className={`bi bi-caret-${expanded ? "down" : "right"}-fill me-2`} />
            <div className="flex-grow-1">
              {error.type}
              <span className="text-secondary-emphasis fs-5 ms-2">
                (<TimeAgo time={error.timestamp} />)
              </span>
            </div>
            <i className="bi bi-exclamation-circle" />
          </div>
        </div>
      </a>
      {expanded && (
        <div className="fs-6 p-2 border-bottom border-start border-end rounded-bottom">
          <pre>
            {inspect(error, {
              breakLength: 20,
              maxCollectionLength: 8,
              customInspect: true,
            } as any)}
          </pre>
        </div>
      )}
    </div>
  );
}

Object.defineProperty(Temporal.Instant.prototype, "inspect", {
  get: function (this: Temporal.Instant) {
    return () => this.toLocaleString();
  },
});
