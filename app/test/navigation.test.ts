import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { deserialize, serialize, type State } from "../src/navigation/state.ts";

describe("navigation ser/de", () => {
  const rec = <T, K extends keyof T = keyof T>(schema: { [K in keyof T]: fc.Arbitrary<T[K]> }) =>
    fc.record<T, K>(schema, { noNullPrototype: true });

  const arbNavigationState = fc.oneof(
    rec({
      screen: fc.constantFrom("login", "archive", "bulk actions", "kanban", "new job", "errors"),
    }),
    rec({
      screen: fc.constant("job detail"),
      uuid: fc.string(),
    }),
    rec({
      screen: fc.constant("edit job"),
      uuid: fc.string(),
    }),
    rec({
      screen: fc.constant("client pairing"),
      channelId: fc.string(),
    }),
  ) satisfies fc.Arbitrary<State>;

  type ArbOf<T> = T extends fc.Arbitrary<infer R> ? R : never;
  // oxlint-disable-next-line no-unused-vars
  function _t(s: State) {
    // Test that the arbitrary fully covers the desired type
    s satisfies ArbOf<typeof arbNavigationState>;
  }

  test("round trips correctly", () => {
    fc.assert(
      fc.property(arbNavigationState, (state) => {
        expect(deserialize(serialize(state))).toStrictEqual(state);
      }),
    );
  });
});
