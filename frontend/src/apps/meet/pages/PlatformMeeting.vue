<template>
	<div
		class="fixed inset-0 flex h-[100dvh] flex-col overflow-hidden bg-surface-base text-ink-gray-9"
		data-meeting-component
		data-theme="dark"
	>
		<MeetingHeader :meeting-id="meetingId" :meeting-title="title">
			<template #right>
				<Button
					v-if="state !== 'joined'"
					size="sm"
					icon-left="lucide-link-2"
					label="Copy link"
					@click="copyLink"
				/>
				<Button
					v-if="state !== 'joined' && !session.isLoggedIn"
					size="sm"
					variant="ghost"
					label="Sign In"
					@click="signIn"
				/>
				<Button
					v-if="canManage && !route.e2ee_pending"
					label="Enable E2EE for next call"
					size="sm"
					@click="control('encrypt')"
				/>
				<Button
					v-if="canManage"
					label="End call for everyone"
					size="sm"
					theme="red"
					@click="endForEveryone"
				/>
			</template>
		</MeetingHeader>

		<p class="shrink-0 px-4 pb-2 text-sm text-ink-gray-7" role="status">
			This call is not end-to-end encrypted.
			<span v-if="route.e2ee_pending">End-to-end encryption is enabled for the next call.</span>
		</p>
		<p v-if="relayPending" class="shrink-0 px-4 pb-2 text-sm text-ink-gray-7" role="status">
			The media relay is unavailable. Waiting for it to return…
		</p>
		<p v-else-if="isRecovering" class="shrink-0 px-4 pb-2 text-sm text-ink-gray-7" role="status">
			Reconnecting…
		</p>
		<p v-if="error" class="shrink-0 px-4 pb-2 text-sm text-ink-red-4" role="alert">
			{{ error }}
		</p>

		<template v-if="state === 'joined'">
			<div class="relative flex flex-1 min-h-0 overflow-hidden">
				<div class="flex flex-1 min-w-0 flex-col p-2.5">
					<MeetingLayout @open-people-panel="peopleOpen = true" />
				</div>
				<PeoplePanel
					v-if="peopleOpen"
					class="absolute inset-y-0 right-0 z-20 w-full bg-surface-base md:static md:w-96"
					:open="true"
					:current-user="local"
					:participants="participants"
					:is-mic-on="Boolean(localTracks.mic)"
					:is-camera-on="Boolean(localTracks.camera)"
					:creator-user-id="hostId"
					:co-hosts="cohostIds"
					:lobby-users="waitingUsers"
					@close="peopleOpen = false"
					@mute-participant="targetAction('mute', $event)"
					@kick-participant="(id, ban) => targetAction(ban ? 'ban' : 'remove', id)"
					@promote-to-cohost="targetAction('cohost', $event)"
					@approve-lobby-user="control('admit', $event)"
					@reject-lobby-user="control('deny', $event)"
					@approve-all-lobby-users="admitAll"
				/>
			</div>
			<MeetingToolbar
				media-only
				:is-chat-open="false"
				:are-captions-available="false"
				:meeting-id="meetingId"
				:meeting-title="title"
				:is-mic-on="Boolean(localTracks.mic)"
				:is-camera-on="Boolean(localTracks.camera)"
				:is-screen-sharing="Boolean(localTracks.screen)"
				:is-people-open="peopleOpen"
				:lobby-user-count="waitingUsers.length"
				@toggle-microphone="toggleSource('mic')"
				@toggle-camera="toggleSource('camera')"
				@toggle-screen-share="toggleSource('screen')"
				@toggle-people="peopleOpen = !peopleOpen"
				@device-changed="changeDevice"
				@end-call="leave"
			/>
			<audio
				v-for="id in remoteAudioIds"
				:key="id"
				:ref="element => setRemoteAudio(id, element)"
				autoplay
				:data-participant-id="id"
			/>
		</template>

		<div v-else-if="state === 'closed'" class="grid flex-1 place-items-center p-5">
			<Button label="Back to meeting preview" @click="$emit('reload-route')" />
		</div>

		<div v-else class="relative flex min-h-0 flex-1 flex-col">
			<MeetingPreview
				admission="page"
				:meeting-id="meetingId"
				:meeting-title="title"
				:is-camera-on="Boolean(previewCamera)"
				:is-mic-on="Boolean(previewMic)"
				:camera-permission-granted="cameraPermission"
				:microphone-permission-granted="micPermission"
				:media-stream="previewStream"
				:is-connecting="state === 'connecting'"
				:current-user-name="local.full_name"
				:set-local-video-ref="element => { previewElement = element }"
				@toggle-microphone="togglePreview('mic')"
				@toggle-camera="togglePreview('camera')"
				@join-from-preview="join()"
				@request-guest-join="join($event)"
				@device-changed="changeDevice"
			/>
			<LobbyOverlay v-if="state === 'waiting'" @leave="leave" />
			<Dialog
				:open="state === 'conflict'"
				title="Switch to this device?"
				@update:open="open => { if (!open && state === 'conflict') state = 'preview' }"
			>
				<template #body-content>
					Joining here stops your audio and video on the other device.
				</template>
				<template #actions>
					<Button variant="solid" label="Switch here" @click="enter({ switchHere: true })" />
					<Button label="Cancel" @click="state = 'preview'" />
				</template>
			</Dialog>
		</div>
	</div>
</template>

<script setup lang="ts">
import { Button, Dialog, toast, useCall } from "frappe-ui";
import { computed, onMounted, onScopeDispose, provide, ref, shallowRef, watchEffect } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import { session } from "@/boot/session";
import { confirmLeave } from "@/utils/confirmLeave";
import { meetingControls } from "../composables/useKeyboardShortcuts";
import LobbyOverlay from "../components/LobbyOverlay.vue";
import MeetingHeader from "../components/MeetingHeader.vue";
import MeetingLayout from "../components/MeetingLayout.vue";
import MeetingPreview from "../components/MeetingPreview.vue";
import MeetingToolbar from "../components/MeetingToolbar.vue";
import PeoplePanel from "../components/PeoplePanel.vue";
import {
	cameraEnabled, micEnabled, selectedCameraId, selectedMicId, selectedSpeakerId,
	setCameraEnabled, setMicEnabled,
} from "../data/mediaPreferences";
import type { Source } from "../media/platformSdk";
import type { AlternateMediaRoute } from "../media/route";
import { usePlatformConnection, type HostAction } from "../media/usePlatformConnection";
import { usePlatformStage } from "../media/usePlatformStage";

const props = defineProps<{ meetingId: string; route: AlternateMediaRoute }>();
const emit = defineEmits<{ "reload-route": [] }>();
const {
	client, sdk, snapshot, state, error, route, callState, guestName, enter, control,
	leave: disconnect, isRecovering, relayPending,
} = usePlatformConnection(props.meetingId, props.route, () => emit("reload-route"));

const previewDetails = useCall<{ title?: string }, { meeting_id: string }>({
	url: "/api/v2/method/suite.meet.api.meeting.get_public_meeting_preview",
	method: "GET",
	immediate: true,
	params: { meeting_id: props.meetingId },
});
const title = computed(() => previewDetails.data?.title || props.meetingId);
const local = computed(() => {
	const participant = snapshot.value?.participants.find(peer => peer.local);
	return {
		user_id: participant?.connection ?? "local",
		full_name: participant?.name || guestName.value || session.user?.full_name || "You",
		is_guest: !session.isLoggedIn,
	};
});
const { participants, peers, localTracks, remoteAudioIds, setRemoteAudio, startSpeakerDetection } =
	usePlatformStage(snapshot, local, (...args) => sdk.value!.attachTrack(...args), client);
const hostId = computed(() => peers.value.find(peer => peer.role === "host")?.connection ?? "");
const cohostIds = computed(() => peers.value.filter(peer => peer.role === "cohost").map(peer => peer.connection));
const canManage = computed(() => state.value === "joined" &&
	(callState.value?.role === "host" || callState.value?.role === "cohost"));
const peopleOpen = ref(false);

async function copyLink() {
	try {
		await navigator.clipboard.writeText(window.location.href);
		toast.success("Meeting link copied");
	} catch {
		toast.error("Could not copy meeting link");
	}
}

function signIn() {
	window.location.href = `/login?redirect-to=${encodeURIComponent(window.location.pathname)}`;
}
const waitingUsers = computed(() => (callState.value?.waiting ?? []).map(user => ({
	userId: user.user_id,
	name: user.full_name,
	isGuest: user.is_guest,
})));

function targetAction(action: HostAction, id: string) {
	const peer = peers.value.find(participant => participant.connection === id);
	const target = peer && callState.value?.participants?.[peer.subject];
	if (target) void control(action, target);
}
provide("isCurrentUserHost", canManage);
provide("hostControls", {
	muteParticipant: (id: string) => targetAction("mute", id),
	kickParticipant: (id: string, ban: boolean) => targetAction(ban ? "ban" : "remove", id),
});
async function admitAll(ids: string[]) {
	for (const id of ids) await control("admit", id);
}
async function endForEveryone() {
	if (await confirmLeave({
		title: "End call for everyone?",
		message: "Everyone will be disconnected from the meeting.",
		confirmLabel: "End call",
	})) await control("end");
}

const previewMic = shallowRef<MediaStreamTrack>();
const previewCamera = shallowRef<MediaStreamTrack>();
const previewElement = shallowRef<HTMLVideoElement | null>(null);
const micPermission = ref(false);
const cameraPermission = ref(false);
const previewStream = computed(() => {
	const tracks = [previewMic.value, previewCamera.value].filter(track => track !== undefined);
	return tracks.length ? new MediaStream(tracks) : null;
});
watchEffect(() => {
	if (previewElement.value) previewElement.value.srcObject = previewStream.value;
});
const previewGeneration = { mic: 0, camera: 0 };
const previewTrack = (source: "mic" | "camera") => source === "mic" ? previewMic : previewCamera;
const deviceId = (source: "mic" | "camera") => source === "mic" ? selectedMicId.value : selectedCameraId.value;
async function setPreview(source: "mic" | "camera", enabled: boolean) {
	const generation = ++previewGeneration[source];
	const target = previewTrack(source);
	if (!enabled) {
		target.value?.stop();
		target.value = undefined;
		return;
	}
	const id = deviceId(source);
	const constraint = id ? { deviceId: { exact: id } } : true;
	try {
		const captured = await navigator.mediaDevices.getUserMedia({
			audio: source === "mic" && constraint,
			video: source === "camera" && constraint,
		});
		if (previewGeneration[source] !== generation) {
			for (const track of captured.getTracks()) track.stop();
			return;
		}
		target.value?.stop();
		target.value = captured.getTracks()[0];
		(source === "mic" ? micPermission : cameraPermission).value = true;
	} catch {
		if (previewGeneration[source] === generation) {
			error.value = source === "mic" ? "Could not open the microphone." : "Could not open the camera.";
		}
	}
}

function togglePreview(source: "mic" | "camera") {
	const enabled = !previewTrack(source).value;
	(source === "mic" ? setMicEnabled : setCameraEnabled)(enabled);
	void setPreview(source, enabled);
}
async function toggleSource(source: Source) {
	const enabled = !localTracks.value[source];
	try {
		await client.value?.setSource(source, enabled, source === "screen" ? undefined : deviceId(source));
		if (source !== "screen") (source === "mic" ? setMicEnabled : setCameraEnabled)(enabled);
	} catch {
		error.value = `Could not change ${source === "mic" ? "the microphone" : source === "camera" ? "the camera" : "screen sharing"}.`;
	}
}

async function changeDevice(event: unknown) {
	const change = event as { type?: string; deviceId?: string };
	const id = change?.deviceId;
	if (typeof id !== "string") return;
	if (change.type === "speaker") {
		if (state.value === "joined" && client.value?.speakerSupported) {
			await client.value.selectSpeaker(id).catch(() => { error.value = "Could not change the speaker."; });
		}
		return;
	}
	if (change.type !== "microphone" && change.type !== "camera") return;
	const source = change.type === "microphone" ? "mic" : "camera";
	if (state.value === "joined" && localTracks.value[source]) {
		await client.value?.selectDevice(source, id).catch(() => { error.value = "Could not change the input device."; });
	} else if (previewTrack(source).value) {
		await setPreview(source, true);
	}
}

function releasePreview() {
	void setPreview("mic", false);
	void setPreview("camera", false);
}
function join(name?: string) {
	startSpeakerDetection();
	const sources = (["mic", "camera"] as const).filter(source => previewTrack(source).value);
	void enter({
		name,
		async onJoined() {
			releasePreview();
			for (const source of sources) await toggleSource(source);
			if (selectedSpeakerId.value && client.value?.speakerSupported) {
				await client.value.selectSpeaker(selectedSpeakerId.value).catch(() => {});
			}
		},
	});
}
async function leave() {
	peopleOpen.value = false;
	try {
		await disconnect();
	} catch {
		error.value = "Could not confirm your departure with the meeting service.";
	}
}

onMounted(() => {
	if (micEnabled.value) void setPreview("mic", true);
	if (cameraEnabled.value) void setPreview("camera", true);
});
onBeforeRouteLeave(() => state.value === "joined"
	? confirmLeave({ title: "Leave meeting?", message: "You will be disconnected from the meeting.", confirmLabel: "Leave meeting" })
	: true);
const toggleMicrophone = async () => state.value === "joined" ? toggleSource("mic") : togglePreview("mic");
const toggleCamera = async () => state.value === "joined" ? toggleSource("camera") : togglePreview("camera");
meetingControls.toggleMicrophone = toggleMicrophone;
meetingControls.toggleCamera = toggleCamera;
watchEffect(() => {
	meetingControls.isMicOn = Boolean(state.value === "joined" ? localTracks.value.mic : previewMic.value);
});
onScopeDispose(() => {
	if (meetingControls.toggleMicrophone === toggleMicrophone) {
		meetingControls.toggleMicrophone = async () => {};
		meetingControls.toggleCamera = async () => {};
		meetingControls.isMicOn = false;
	}
	releasePreview();
});
</script>
