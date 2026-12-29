// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { ApplicationListItem } from "@dogear/shared";

// happy-dom cannot run a native drag, so capture each card's draggable()
// config and call its preview hook the way Pragmatic does at drag start.
// (A real drag in Chrome is checked separately.)
const configs = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@atlaskit/pragmatic-drag-and-drop/element/adapter", () => ({
  draggable: (config: Record<string, unknown>) => {
    configs.push(config);
    return () => {};
  },
  dropTargetForElements: () => () => {},
  monitorForElements: () => () => {},
}));

const { Board } = await import("./Board");

afterEach(() => {
  cleanup();
  configs.length = 0;
});

const job: ApplicationListItem = {
  id: "a",
  company: "Acme",
  roleTitle: "Engineer",
  jobUrl: null,
  source: null,
  currentStatus: "applied",
  closedReason: null,
  nextFollowUpOn: null,
  closesOn: null,
  optFit: "unknown",
  sponsorship: "unknown",
  workAuthNote: null,
  linkedinCompanyUrl: null,
  notes: null,
  createdAt: "2026-12-10T12:00:00.000Z",
  updatedAt: "2026-12-10T12:00:00.000Z",
  lastActivityAt: "2026-12-10T12:00:00.000Z",
  nextInterview: null,
  peopleCount: 0,
};

describe("board card drag preview", () => {
  it("replaces the browser's ghost image with a transparent pixel", () => {
    const router = createMemoryRouter(
      [
        {
          path: "*",
          element: (
            <Board
              applications={[job]}
              columns={["saved", "applied", "screen", "interview", "offer", "closed"]}
              now={new Date("2026-12-19T15:00:00Z")}
              onMove={() => true}
              onLeftList={() => {}}
            />
          ),
        },
      ],
      { initialEntries: ["/tracker"] },
    );
    render(<RouterProvider router={router} />);

    const config = configs.at(-1)!;
    expect(config.onGenerateDragPreview).toBeTypeOf("function");
    const nativeSetDragImage = vi.fn();
    (config.onGenerateDragPreview as (args: { nativeSetDragImage: typeof nativeSetDragImage }) => void)({
      nativeSetDragImage,
    });

    expect(nativeSetDragImage).toHaveBeenCalledOnce();
    const [image, x, y] = nativeSetDragImage.mock.calls[0]!;
    expect(image).toBeInstanceOf(HTMLImageElement);
    expect((image as HTMLImageElement).src).toMatch(/^data:image\/gif;base64,/);
    expect([x, y]).toEqual([0, 0]);
  });
});
