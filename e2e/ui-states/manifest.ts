import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { AnyStateMachine } from "xstate";
import type { StateMeta } from "./flow";

export interface FlowManifest {
	id: string;
	title: string;
	source: string;
	initial: string;
	states: StateRecord[];
	edges: EdgeRecord[];
}

interface StateRecord {
	id: string;
	description: string;
	transient: boolean;
	formerly?: string[];
	screenshot: string | null;
	parent: string | null;
	via: string | null;
}

export interface EdgeRecord {
	from: string;
	event: string;
	to: string;
}

export function describeMachine(machine: AnyStateMachine): Pick<FlowManifest, "initial" | "states"> {
	const ids = Object.keys(machine.states);
	const states = Object.entries(machine.states).map(([id, node]) => {
		const meta: StateMeta | undefined = node.meta;
		if (!meta?.description) throw new Error(`${machine.id}: state ${id} has no meta.description`);
		const formerly = meta.formerly ?? [];
		const taken = formerly.find((old) => ids.includes(old));
		if (taken) throw new Error(`${machine.id}: state ${id} was formerly ${taken}, which is still a state`);
		const record: StateRecord = {
			id,
			description: meta.description,
			transient: meta.transient ?? false,
			screenshot: null,
			parent: null,
			via: null,
		};
		if (formerly.length) record.formerly = formerly;
		return record;
	});
	const { initial } = machine.config;
	if (typeof initial !== "string") throw new Error(`${machine.id} has no initial state`);
	return { initial, states };
}

export function writeManifest(outDir: string, manifest: FlowManifest): void {
	const path = resolve(outDir, `${manifest.id}.json`);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, JSON.stringify(manifest, null, "\t"));
}
