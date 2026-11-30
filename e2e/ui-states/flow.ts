import type { Browser, Locator } from "@playwright/test";
import { setup, type AnyEventObject, type AnyStateMachine, type EventObject } from "xstate";
import type { BaseScene, Scene } from "./scene";

export interface Flow<TEvent extends EventObject = EventObject, TScene extends BaseScene = Scene> {
	id: string;
	title: string;
	source: string;
	machine: AnyStateMachine;
	open?(browser: Browser): Promise<TScene>;
	folderTitle?: string;
	prepare?(browser: Browser): Promise<void>;
	restore?(browser: Browser): Promise<void>;
	enter(scene: TScene): Promise<void>;
	events: Record<TEvent["type"], (scene: TScene) => Promise<void>>;
	settle?: Partial<Record<string, (scene: TScene) => Promise<void>>>;
	frame?(scene: TScene, state: string): Locator | null;
}

export interface StateMeta {
	description: string;
	transient?: boolean;
	formerly?: string[];
}

export type AnyFlow = Flow<EventObject, BaseScene>;

export function defineFlow<TEvent extends EventObject, TScene extends BaseScene = Scene>(
	flow: Flow<TEvent, TScene>,
): AnyFlow {
	// SAFETY: a flow only ever receives the scene its own `open` made, or the Drive scene when it has no `open`.
	return flow as AnyFlow;
}

export function setupFlow<TEvent extends AnyEventObject>() {
	// SAFETY: `types` only carries the compile-time type; XState never reads the object at runtime.
	return setup({ types: { events: {} as TEvent } });
}
