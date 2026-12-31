<template>
  <div class="w-full">
    <iframe
      v-if="srcdoc"
      ref="frame"
      class="w-full"
      :class="{ invisible: !isMeasured }"
      :style="{ height: `${height ?? 1}px` }"
      scrolling="yes"
      sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads"
      :srcdoc
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'

import { mailReader, useMailDates } from '@/apps/mail/composables/useMailDates'
import { isMac } from '@/apps/mail/utils'
import { useComposeMail, useScreenSize, useTheme } from '@/apps/mail/utils/composables'
import {
  declaresFixedPalette,
  isArtDirected,
  normalizeToLightScheme,
  remapEmailForDarkMode,
} from '@/apps/mail/utils/darkMail'
import { heldInlineImages, sendInlineImages } from '@/apps/mail/utils/frameImages'
import { listenToFrame } from '@/apps/mail/utils/frameMessages'
import { highlightBody } from '@/apps/mail/utils/highlightBody'
import { wholeStyleSheet } from '@/apps/mail/utils/html'
import type { NamedDate } from '@/apps/mail/utils/mailDates'
import { mailDocumentPolicy, scriptNonce } from '@/apps/mail/utils/mailDocumentPolicy'
import { parseMailto } from '@/apps/mail/utils/mailto'
import { findQuoteRoots } from '@/apps/mail/utils/quotedContent'
import { sanitizeEmailHtml } from '@/apps/mail/utils/sanitizeEmail'

const {
  content,
  blockImages = false,
  highlight = '',
  sentAt,
  asSent = false,
  askBeforeLinks = false,
} = defineProps<{
  content: string
  blockImages?: boolean
  highlight?: string
  sentAt?: string
  asSent?: boolean
  askBeforeLinks?: boolean
}>()
const emit = defineEmits<{
  pickDate: [date: NamedDate]
  adaptable: [adaptable: boolean]
  openLink: [url: string]
}>()
const mailDates = useMailDates()

const { dataTheme } = useTheme()
const { isMobile } = useScreenSize()
const { requestCompose } = useComposeMail()
const frame = useTemplateRef<HTMLIFrameElement>('frame')

const height = ref<number>()
const isMeasured = computed(() => height.value !== undefined)

const tellLinkRule = () =>
  frame.value?.contentWindow?.postMessage({ type: 'link-rule', ask: askBeforeLinks }, '*')
watch(() => askBeforeLinks, tellLinkRule)

const handleMessage = (event: MessageEvent) => {
  if (event.data?.type === 'height') {
    if (event.source !== frame.value?.contentWindow) return
    const reported: unknown = event.data.height
    if (typeof reported === 'number' && Number.isFinite(reported) && reported >= 0)
      height.value = reported
    return
  }
  if (event.data?.type === 'zoom') {
    const iframe = frame.value
    if (!iframe || event.source !== iframe.contentWindow) return
    const { height: reported, shift } = event.data
    if (typeof reported !== 'number' || !Number.isFinite(reported) || reported < 0) return
    height.value = reported
    iframe.style.height = `${reported}px`
    if (typeof shift === 'number' && Number.isFinite(shift)) {
      const thread = scrollerOf(iframe)
      if (thread) thread.scrollTop += shift
    }
    return
  }
  if (event.data?.type === 'swipe-point') {
    if (event.source !== frame.value?.contentWindow) return
    const { phase, x, y, count } = event.data
    if (!['start', 'move', 'end', 'cancel'].includes(phase)) return
    if (typeof x !== 'number' || typeof y !== 'number') return
    window.dispatchEvent(
      new CustomEvent('email-swipe-point', {
        detail: { phase, x, y, count: typeof count === 'number' ? count : 1 },
      }),
    )
    return
  }
  if (event.data?.type === 'mail-date') {
    if (event.source !== frame.value?.contentWindow) return
    const date = body.value.dates[Number(event.data.index)]
    if (date) emit('pickDate', date)
    return
  }
  if (event.data?.type === 'mailto') {
    if (event.source !== frame.value?.contentWindow) return

    const draft = parseMailto(String(event.data.href ?? ''))
    if (draft) requestCompose(draft)
    return
  }
  if (event.data?.type === 'link') {
    if (event.source !== frame.value?.contentWindow) return
    const url = String(event.data.href ?? '')
    if (/^https?:/i.test(url) && URL.canParse(url)) emit('openLink', url)
    return
  }
  if (event.data?.type === 'link-rule') {
    if (askBeforeLinks && event.source === frame.value?.contentWindow) tellLinkRule()
    return
  }
  if (event.data?.type === 'inline-images') {
    const target = frame.value?.contentWindow
    if (target && event.source === target) sendInlineImages(body.value.images, target)
    return
  }
  if (event.data?.type === 'pointerdown') {
    const iframe = frame.value
    if (!iframe || event.source !== iframe.contentWindow) return
    iframe.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }))
    return
  }
  if (event.data?.type !== 'keyboard' || event.source !== frame.value?.contentWindow) return

  const keyboardEvent = new KeyboardEvent(event.data.eventType, {
    key: event.data.key,
    ctrlKey: event.data.ctrlKey,
    shiftKey: event.data.shiftKey,
    altKey: event.data.altKey,
    metaKey: event.data.metaKey,
    bubbles: true,
  })
  document.dispatchEvent(keyboardEvent)
}

const MAX_ZOOM = 3

const scrollerOf = (from: Element) => {
  for (let el = from.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el)
    if (overflowY === 'auto' || overflowY === 'scroll') return el
  }
  return null
}

let stopListening = () => {}
onMounted(() => (stopListening = listenToFrame(() => frame.value?.contentWindow, handleMessage)))
onUnmounted(() => stopListening())

const collapseQuotes = (doc: Document) => {
  findQuoteRoots(doc).forEach((quote) => {
    quote.classList.add('quote-hidden')
    const button = doc.createElement('button')
    button.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>'
    const label = doc.createElement('span')
    label.textContent = __('Show quoted text')
    button.dataset.show = __('Show quoted text')
    button.dataset.hide = __('Hide quoted text')
    button.appendChild(label)
    button.className = 'quote-toggle'
    quote.parentNode?.insertBefore(button, quote)
  })
}

const keepStylesWhole = (doc: Document) => {
  doc.querySelectorAll('style').forEach((style) => {
    style.textContent = wholeStyleSheet(style.textContent ?? '')
  })
}

const body = computed(() => {
  const waiting = !!sentAt && mailDates.value === undefined
  const doc = new DOMParser().parseFromString(sanitizeEmailHtml(content, blockImages), 'text/html')
  normalizeToLightScheme(doc)
  const adapts = dataTheme.value === 'dark' && !declaresFixedPalette(doc) && !isArtDirected(doc)
  const remapped = adapts && !asSent
  if (remapped) remapEmailForDarkMode(doc)
  const dates =
    sentAt && mailDates.value
      ? mailDates.value.markMailDates(doc, sentAt, mailReader(), __('Create event'))
      : []
  if (doc.body) highlightBody(doc.body, highlight)
  collapseQuotes(doc)
  keepStylesWhole(doc)
  const images = heldInlineImages(doc)
  return { html: doc.documentElement.outerHTML, adapts, remapped, dates, images, waiting }
})

watch(
  () => body.value.adapts,
  (adapts) => emit('adaptable', adapts),
  { immediate: true },
)

const frameTheme = computed(() => (asSent ? 'light' : dataTheme.value))
const colors = computed(() => THEME_CONFIG[frameTheme.value])
const nonce = scriptNonce()

const srcdoc = computed(() => {
  if (body.value.waiting) return null
  const { html: transformedContent, remapped } = body.value

  return `
		<!DOCTYPE html>
		<html>
		<head>
			${mailDocumentPolicy(blockImages, nonce)}
			<meta name="viewport" content="width=device-width, initial-scale=1">
			<meta name="color-scheme" content="${frameTheme.value}">
			<meta charset="UTF-8">
			<style>
				body {
					font-family: InterVar, ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji";
					font-size: 14px;
					line-height: 1.42857;
					background-color: ${colors.value.background};
					/* Art-directed (unremapped) emails bring a light-calibrated design of
					   their own, so the fallback text color follows the light theme then. */
					color: ${remapped ? colors.value.text : THEME_CONFIG.light.text};
					margin: 0;
					/* 'anywhere' (unlike 'break-word') also shrinks min-content width, so an
					   unbreakable run (nbsp-joined text, long URLs) inside a table cell can't
					   force the table wider than the viewport. */
					overflow-wrap: anywhere;
				}

				/* Emails routinely hardcode widths (width attrs, inline styles); clamp them to the
				   viewport so the message reflows instead of scrolling sideways. max-width wins over
				   both the width attribute and inline width, covering every fixed-width variant.
				   An author's own narrower cap is handed back by normalizeWidths() below, which
				   re-asserts it inline — the one declaration that outranks this one. */
				table, td, th, div {
					max-width: 100% !important;
				}

				/* Width only — never height. A blanket height:auto overrules authored
				   squares (an avatar with border-radius:50% renders as an ellipse of the
				   photo's intrinsic ratio). Images render as authored; the one case that
				   can't — a fixed width wider than the pane — is rewritten by
				   normalizeWidths() below, which drops that image's height with it. */
				img {
					max-width: 100% !important;
				}

				blockquote {
					margin: 8px 0;
					padding-left: 12px;
					border-left: 1px solid ${colors.value.buttonHover};
				}

				/* Fallback for links the email leaves uncolored — the UA default
				   (#0000EE) is unreadable on the remapped dark canvas. Author styles
				   come later in the document, so they still win. */
				${remapped ? `a { color: ${THEME_CONFIG.dark.link}; }` : ''}

				table {
					color: inherit !important;
				}

				button {
					background: none;
					border: none;
					cursor: pointer;
					padding: 0;
				}

				.quote-hidden {
					display: none;
				}

				/* A quiet outlined pill: it says something is folded away without standing out more
				   than the message it sits in. */
				.quote-toggle {
					display: inline-flex;
					align-items: center;
					gap: 6px;
					height: 24px;
					padding: 0 10px;
					border: 1px solid ${colors.value.outline};
					border-radius: 999px;
					color: ${colors.value.muted};
					font-size: 13px;
					transition: background .2s;
					margin: 12px 0;
					/* iOS paints its own tap highlight over a pressed button, which shows blue on a
					   phone; the press is shown by the button's own shade instead. */
					-webkit-tap-highlight-color: transparent;
				}

				/* A phone keeps :hover on whatever was tapped last, which held the button shaded after
				   a tap: there the shade lasts as long as the press. */
				@media (hover: hover) {
					.quote-toggle:hover {
						background: ${colors.value.button};
					}
				}

				.quote-toggle:active {
					background: ${colors.value.button};
				}

				/* A finger's size on a phone. Keyed on the app's own isMobile, not an iframe media
				   query: the iframe only knows the reading pane's width, and a desktop pane narrowed
				   by the sidebar is not a phone. */
				${
          isMobile.value
            ? `.quote-toggle {
						height: 32px;
						padding: 0 12px;
						font-size: 14px;
					}`
            : ''
        }

				.email-pixel {
					display: none !important;
					visibility: hidden !important;
					width: 0 !important;
					height: 0 !important;
					overflow: hidden !important;
				}

				img[data-blocked-image] {
					display: none !important;
				}

				/* A date the reader can make an event of: underlined in the text's own colour, faintly,
				   so it reads on any canvas the mail paints, and drawn without moving a thing. */
				[data-mail-date] {
					text-decoration: underline;
					text-decoration-color: color-mix(in srgb, currentColor 50%, transparent);
					text-underline-offset: 2px;
					cursor: pointer;
				}

				[data-mail-date]:hover {
					text-decoration-color: currentColor;
				}

				/* Code keeps its line breaks and indentation but wraps a line too long for the
				   pane, as Gmail does: unwrapped, one long line (an inline <code> run in a
				   notification) widened the whole message past the pane. */
				pre, code {
					font-family: 'Courier New', Courier, monospace;
					white-space: pre-wrap;
				}
			</style>
		</head>
		<body>
			${transformedContent}
			<script nonce="${nonce}">
				// The stylesheet's max-width clamp can't reach fixed-width tables nested
				// inside other tables: during the outer table's intrinsic sizing a
				// percentage max-width counts as auto, so the inner pixel width still
				// propagates up and the whole grid overflows. Rewrite any fixed pixel
				// width wider than the sheet instead. Desktop panes are wider than the
				// usual 600px email grid, so this effectively only bites on mobile.
				const normalizeWidths = () => {
					const limit = document.documentElement.clientWidth;
					if (!limit) return;
					document.querySelectorAll('[width], [style*="width"]').forEach((el) => {
						const style = el.style;
						// The authored box is stashed before the first rewrite, since writing
						// '100%' destroys it and a resize back to a wide pane must restore it —
						// the iframe persists across pane-width changes.
						const img = el.tagName === 'IMG';
						if (img && el.dataset.authorWidth === undefined) {
							el.dataset.authorWidth = el.getAttribute('width') ?? '';
							el.dataset.authorStyleWidth = style.width;
							el.dataset.authorStyleHeight = style.height;
						}
						const attrWidth = img
							? parseInt(el.dataset.authorWidth, 10)
							: parseInt(el.getAttribute('width'), 10);
						const styleWidth = img ? el.dataset.authorStyleWidth : style.width;
						let clamped = false;
						if (attrWidth > limit) {
							el.setAttribute('width', '100%');
							clamped = true;
						} else if (img && attrWidth > 0) {
							el.setAttribute('width', el.dataset.authorWidth);
						}
						if (styleWidth.endsWith('px')) {
							if (parseFloat(styleWidth) > limit) {
								style.width = '100%';
								clamped = true;
							} else if (img) {
								style.width = styleWidth;
							}
						}
						// An image we narrowed must shed its authored height with the width, or
						// the photo squashes; one that fits again gets its authored box back —
						// otherwise the email is the author's.
						if (img) {
							if (clamped) style.height = 'auto';
							else style.height = el.dataset.authorStyleHeight;
						}
						if (style.minWidth.endsWith('px') && parseFloat(style.minWidth) > limit) style.minWidth = '0';

						// A percentage width capped by a pixel max-width is how every responsive
						// email builds its centered column. The sheet's blanket clamp outranks that
						// cap (stylesheet !important beats a plain inline declaration) and flattens
						// the column across the pane, so hand it back as inline !important — the one
						// declaration that outranks the sheet. Only while it is narrower than the
						// viewport: any wider and the clamp is what stops sideways scrolling. The
						// author's value is stashed on first pass, since writing to max-width
						// destroys it and a resize back to a wide pane has to restore it.
						if (el.dataset.authorMaxWidth === undefined && style.maxWidth.endsWith('px'))
							el.dataset.authorMaxWidth = style.maxWidth;
						const cap = parseFloat(el.dataset.authorMaxWidth);
						if (cap > 0)
							style.setProperty('max-width', cap > limit ? '100%' : el.dataset.authorMaxWidth, 'important');
					});
				};

				// The stylesheet clamp can also shrink an image normalizeWidths never
				// rewrote — a pixel width in a table cell narrower than the pane, or a
				// height-only declaration whose intrinsic width overflows. Only layout
				// knows, and only once the bitmap arrives (naturalWidth is 0 before
				// load): if the box the image got is narrower than the width its height
				// was drawn for, shed that height. Percentage widths are left alone —
				// fluid width against a fixed height is the author's own design.
				// A height-only image scales its width from that height, so the width
				// it was drawn for is the height at the bitmap's aspect — not the
				// bitmap's own width, which a 24px logo cut from a large PNG never
				// reaches and must not be inflated to.
				const unsquashImages = () => {
					document.querySelectorAll('img').forEach((img) => {
						const authored = img.dataset.authorWidth ?? img.getAttribute('width') ?? '';
						const authoredStyle = img.dataset.authorStyleWidth ?? img.style.width;
						if (authoredStyle.includes('%') || authored.includes('%')) return;
						const drawn =
							(authoredStyle.endsWith('px') && parseFloat(authoredStyle)) ||
							parseFloat(authored) ||
							(img.naturalHeight ? img.clientHeight * (img.naturalWidth / img.naturalHeight) : 0);
						if (!img.clientWidth) return;
						if (drawn > img.clientWidth + 1) {
							// Stash before overwriting, so widening the pane can undo this too.
							if (img.dataset.authorStyleHeight === undefined)
								img.dataset.authorStyleHeight = img.style.height;
							img.style.height = 'auto';
						} else if (img.style.height === 'auto' && img.dataset.authorStyleHeight !== undefined) {
							// The box fits again — the authored height comes back with it.
							img.style.height = img.dataset.authorStyleHeight;
						}
					});
				};

				// A phone layout can leave a text column narrower than its own padding (Google Workspace
				// alerts: 25% of 344px, less 80px), and the wrapping above then breaks every word into
				// letters. A column under two ems wide holding a longer word than that takes the full
				// width instead. Left alone: cells sharing a row, which would squeeze each other; clipped
				// boxes, which hide preview text; and vertical or CJK text, which can be meant to run down.
				const widened = [];
				const narrowColumns = () =>
					widened.splice(0).forEach(([el, authored]) => (el.style.cssText = authored));
				const widenColumns = () => {
					narrowColumns();
					document.querySelectorAll('td, th, div').forEach((el) => {
						if (!el.clientWidth) return;
						const style = getComputedStyle(el);
						const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
						if (room >= 2 * parseFloat(style.fontSize)) return;
						if (!/[^\\s\\u2e80-\\u9fff\\uac00-\\ud7af]{4}/.test(el.textContent)) return;
						if (style.display === 'table-cell' && el.parentElement.children.length > 1) return;
						if (style.overflowX !== 'visible' || style.writingMode.startsWith('vertical')) return;
						widened.push([el, el.style.cssText]);
						el.style.setProperty('box-sizing', 'border-box', 'important');
						el.style.setProperty('width', '100%', 'important');
					});
				};

				// The last resort, as in Apple Mail: what still overflows once everything that can
				// reflow has (a row of fixed-size images, a nowrap run, a grid's own min-width) is
				// scaled down to the pane, never clipped at its edge or panned inside it. Zoom rather
				// than a transform, so the frame's measured height shrinks with it. A zoomed body that
				// kept following the pane would get wider by the same scale, and whatever takes its
				// width from the body (a 100% column with padding) would overflow again, so the body
				// is laid out once as on a pane as wide as the message, held at that width, and that
				// layout is what gets scaled. Everything is measured unzoomed, where every browser
				// agrees. Each pass lets go of the hold before anything else measures, so a pane that
				// widens gets the message back at full size.
				const root = document.documentElement;
				const bodyStyle = document.body.style;
				// The hold saves the value each property had just before it (a sent <body style>, or
				// what normalizeWidths wrote this pass) and puts it back on release; mail that fits
				// is never touched.
				let heldOver = null;
				const hold = (values) => {
					heldOver ??= {};
					Object.entries(values).forEach(([name, value]) => {
						if (!(name in heldOver))
							heldOver[name] = [bodyStyle.getPropertyValue(name), bodyStyle.getPropertyPriority(name)];
						bodyStyle.setProperty(name, value, 'important');
					});
				};
				const release = () => {
					if (!heldOver) return;
					Object.entries(heldOver).forEach(([name, saved]) => bodyStyle.setProperty(name, ...saved));
					heldOver = null;
				};
				let fit = 1;
				const fitToPane = () => {
					fit = 1;
					const pane = root.clientWidth;
					const content = root.scrollWidth;
					if (!pane || content <= pane + 1) return;
					const rootWidth = [root.style.getPropertyValue('width'), root.style.getPropertyPriority('width')];
					root.style.setProperty('width', content + 'px', 'important');
					const width = document.body.getBoundingClientRect().width;
					root.style.setProperty('width', ...rootWidth);
					hold({ 'box-sizing': 'border-box', width: width + 'px', 'min-width': '0', 'max-width': 'none' });
					fit = pane / root.scrollWidth;
					hold({ zoom: String(fit) });
				};

				// The reader's own zoom on top of that (a pinch, a double tap, below): 1 is the message as
				// fitted. A transform, not zoom: WebKit leaves out of a zoom the font sizes a mail sets
				// on its own elements, so their text would stay as it was while the rest grew. A scaled
				// body still reaches as wide and as low as it is drawn, so the frame scrolls sideways
				// over it and messageHeight measures it as drawn.
				let scale = 1;
				const applyScale = () => {
					if (scale === 1) {
						bodyStyle.removeProperty('transform');
						bodyStyle.removeProperty('transform-origin');
						return;
					}
					bodyStyle.setProperty('transform-origin', '0 0', 'important');
					bodyStyle.setProperty('transform', 'scale(' + scale + ')', 'important');
				};
				// Everything is measured unscaled, and a zoomed message is put back where it was scrolled to.
				const unscaled = (measure) => () => {
					const x = window.scrollX;
					bodyStyle.removeProperty('transform');
					measure();
					applyScale();
					if (scale !== 1) window.scrollTo(x, window.scrollY);
				};

				const normalizeAll = unscaled(() => {
					// Release first: normalizeWidths writes the same properties the hold saved.
					release();
					narrowColumns();
					normalizeWidths();
					widenColumns();
					unsquashImages();
					fitToPane();
				});
				normalizeAll();
				// Only a new width lays the message out again: the frame also resizes each time the
				// message's height changes, as zooming does at every step. The root's box, not
				// clientWidth: a collapsed message's frame keeps its window's width, but its root has
				// no box, so a message first laid out when it is opened is laid out then.
				let laidOutWidth = root.getBoundingClientRect().width;
				window.addEventListener('resize', () => {
					const width = root.getBoundingClientRect().width;
					if (!width || width === laidOutWidth) return;
					laidOutWidth = width;
					normalizeAll();
				});
				// An image that fails changes the layout as surely as one that arrives, so both
				// refit; the window's own load is the backstop once every image has settled.
				const refit = unscaled(() => {
					// Release first, so what follows measures the unheld layout.
					release();
					widenColumns();
					unsquashImages();
					fitToPane();
				});
				document.querySelectorAll('img').forEach((img) => {
					img.addEventListener('load', refit);
					img.addEventListener('error', refit);
				});
				window.addEventListener('load', refit);

				// The frame has no session of its own, so the page reads the message's inline images
				// and hands them in here.
				const inlineImages = document.querySelectorAll('img[data-inline-image]');
				if (inlineImages.length) {
					window.addEventListener('message', (e) => {
						if (e.source !== window.parent || e.data?.type !== 'inline-image') return;
						const src = URL.createObjectURL(e.data.image);
						inlineImages.forEach((img) => {
							if (img.dataset.inlineImage === String(e.data.index)) img.src = src;
						});
					});
					window.parent.postMessage({ type: 'inline-images' }, '*');
				}

				// The frame is as tall as the page makes it, and the page only knows what it is told
				// here: the height of the message, each time it changes. A sheet that fills its window
				// (html, body { height: 100% }) would make the message as tall as the frame, which
				// could then never shrink to it, so both take their height from their content.
				root.style.setProperty('height', 'auto', 'important');
				bodyStyle.setProperty('height', 'auto', 'important');
				// The message is as tall as its root's box, unless something is drawn below that box:
				// positioned content, a negative margin. scrollHeight says how far down that reaches,
				// but never less than the frame's own height, so in a frame taller than the box it
				// says nothing, and only the elements themselves can tell. Their answer is held to
				// scrollHeight, which content clipped by its own container would otherwise pass.
				const messageHeight = () => {
					const box = Math.ceil(root.getBoundingClientRect().height);
					const reach = root.scrollHeight;
					if (reach <= box || reach > root.clientHeight) return Math.max(box, reach);
					let lowest = box;
					document.body.querySelectorAll('*').forEach((el) => {
						lowest = Math.max(lowest, el.getBoundingClientRect().bottom + window.scrollY);
					});
					return Math.min(Math.ceil(lowest), reach);
				};
				// Collapsed, the message is not laid out and has no height: the frame keeps the one
				// it had, and hears again when the message is opened.
				// Zoomed, the message is as tall as it is at its own size, times the zoom. Measuring that
				// can walk every element, so it is measured once and kept for as long as the message
				// stays as it is, not at each step of a pinch.
				let natural;
				const measureNatural = unscaled(() => {
					natural = messageHeight();
				});
				const scaledHeight = () => Math.ceil(natural * scale);
				let reported;
				// The frame resizes at each step of a zoom, to the height posted for it: what is drawn
				// below the root's box can only have moved when the message is at its own size.
				const reportHeight = (remeasure = true) => {
					// Not clientWidth: a hidden frame keeps its window's width, but its root has no box.
					if (!root.getBoundingClientRect().width) return;
					if (remeasure || natural === undefined) measureNatural();
					const height = scaledHeight();
					if (height === reported) return;
					reported = height;
					window.parent.postMessage({ type: 'height', height }, '*');
				};
				// Whatever changes the root's box is seen here: an image or a font arriving, the
				// quoted trail opening, the pane changing width. What is drawn below the box can
				// change without it, when an image there arrives or the frame is resized.
				const remeasureHeight = () => reportHeight();
				new ResizeObserver(remeasureHeight).observe(root);
				window.addEventListener('resize', () => reportHeight(scale === 1));
				window.addEventListener('load', remeasureHeight);
				document.querySelectorAll('img').forEach((img) => {
					img.addEventListener('load', remeasureHeight);
					img.addEventListener('error', remeasureHeight);
				});

				// A sandboxed frame can run in a process of its own: its script may run before it is told
				// its width, and the browser puts off drawing it while it is out of view, so neither the
				// observer nor a resize is heard. The message is laid out and measured here as soon as
				// there is a width; one still collapsed is heard from when it is opened.
				const layOutOnceSized = (tries) => {
					if (root.getBoundingClientRect().width) window.dispatchEvent(new Event('resize'));
					else if (tries) setTimeout(layOutOnceSized, 16, tries - 1);
				};
				layOutOnceSized(60);

				// Forward keyboard events to parent
				['keydown', 'keyup', 'keypress'].forEach(eventType => {
					document.addEventListener(eventType, (e) => {
						// ⌘P on a Mac, Ctrl+P elsewhere, is the thread's: forwarded, it prints the
						// conversation. Left to the browser too, it would first print the whole app.
						if (eventType === 'keydown' && e.${isMac ? 'metaKey' : 'ctrlKey'} && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p')
							e.preventDefault();
						window.parent.postMessage({
							type: 'keyboard',
							eventType: eventType,
							key: e.key,
							ctrlKey: e.ctrlKey,
							shiftKey: e.shiftKey,
							altKey: e.altKey,
							metaKey: e.metaKey,
						}, '*');
					});
				});

				// Presses never leave the frame, so a popover open over the page (a message's
				// details, an invite's event) could not hear the one that should close it.
				document.addEventListener('pointerdown', () => {
					window.parent.postMessage({ type: 'pointerdown' }, '*');
				});

				// A date picked in the message goes to the app to make an event of: a press and release
				// in place that selected nothing. A drag, or a press that ends a selection, is the reader
				// selecting text.
				const pickDate = (mark) =>
					window.parent.postMessage({ type: 'mail-date', index: mark.dataset.mailDate }, '*');
				document.addEventListener('keydown', (e) => {
					const mark = e.target.closest?.('[data-mail-date]');
					if (!mark || (e.key !== 'Enter' && e.key !== ' ')) return;
					e.preventDefault();
					pickDate(mark);
				});
				// A date is focusable so Tab reaches it, but a browser starts no selection at the edge of
				// a focusable element: while a press on it lasts it isn't one. It is again once the press
				// ends, wherever it ends, and before any key can move focus. Where the press began tells
				// a tap from a drag; a click with no press of its own (a screen reader's) is a pick.
				let press = null;
				let unfocused = null;
				const refocusable = () => {
					unfocused?.setAttribute('tabindex', '0');
					unfocused = null;
				};
				document.addEventListener('pointerdown', (e) => {
					refocusable();
					const mark = e.target.closest?.('[data-mail-date]');
					press = mark ? { x: e.clientX, y: e.clientY, date: mark.dataset.mailDate } : null;
					if (!mark?.hasAttribute('tabindex')) return;
					mark.removeAttribute('tabindex');
					unfocused = mark;
				}, true);
				['pointerup', 'lostpointercapture', 'keydown'].forEach((type) =>
					document.addEventListener(type, refocusable, true),
				);
				document.addEventListener('pointercancel', () => {
					refocusable();
					press = null;
				}, true);
				// A drag let go outside the frame sends no pointerup here: the pointer back without a
				// button down says it is over.
				document.addEventListener('pointermove', (e) => {
					if (!e.buttons) refocusable();
				}, true);
				const moved = (e, mark) => {
					const pressed = press;
					press = null;
					if (!pressed || pressed.date !== mark.dataset.mailDate) return false;
					return Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 4;
				};

				// Forward link clicks to parent. A link comes first, whatever is around it: the frame
				// never follows one itself.
				let asksBeforeLinks = false;
				window.addEventListener('message', (e) => {
					if (e.source === window.parent && e.data?.type === 'link-rule') asksBeforeLinks = e.data.ask;
				});
				window.parent.postMessage({ type: 'link-rule' }, '*');
				const handedToPage = (anchor) => {
					const href = String(anchor.href);
					if (!asksBeforeLinks || !/^https?:/i.test(href)) return false;
					window.parent.postMessage({ type: 'link', href }, '*');
					return true;
				};
				document.addEventListener('auxclick', (e) => {
					const anchor = e.button === 1 && e.target.closest('a, area');
					if (anchor && handedToPage(anchor)) e.preventDefault();
				});
				document.addEventListener('click', (e) => {
					const anchor = e.target.closest('a, area');
					if (anchor) {
						e.preventDefault();
						if (handedToPage(anchor)) return;
						const href = anchor.getAttribute('href')?.trim();
						if (!href) return;
						// A mailto belongs to this app: opening it would hand the OS's default
						// mail client a draft the user has to finish somewhere else.
						if (/^mailto:/i.test(href)) {
							window.parent.postMessage({ type: 'mailto', href: anchor.href }, '*');
							return;
						}
						window.open(anchor.href, '_blank', 'noopener,noreferrer');
						return;
					}
					// A quoted trail's toggle (see collapseQuotes) shows or hides the trail after it.
					const toggle = e.target.closest('.quote-toggle');
					if (toggle?.nextElementSibling && toggle.lastElementChild) {
						const hidden = toggle.nextElementSibling.classList.toggle('quote-hidden');
						toggle.lastElementChild.textContent = hidden ? toggle.dataset.show : toggle.dataset.hide;
						return;
					}
					const mark = e.target.closest('[data-mail-date]');
					if (!mark) return;
					e.preventDefault();
					if (!moved(e, mark) && document.getSelection()?.isCollapsed !== false) pickDate(mark);
				});

				// Every touch point goes up to the page, which pulls the thread sideways under the finger
				// (useThreadSwipe): touches never leave the frame, so the page cannot see them otherwise.
				// Screen coordinates, as the page reads its own: the frame moves with the thread it is
				// in, so a point inside it would shift under the finger. A gesture that starts on
				// horizontally scrollable content (an overflowing body included) means scroll, and is
				// not sent.
				const inHorizontalScroller = (el) => {
					const doc = document.documentElement;
					if (doc.scrollWidth > doc.clientWidth + 1) return true;
					for (; el && el.nodeType === 1; el = el.parentElement) {
						if (el.scrollWidth > el.clientWidth + 1) {
							const overflowX = getComputedStyle(el).overflowX;
							if (overflowX === 'auto' || overflowX === 'scroll') return true;
						}
					}
					return false;
				};
				const sendPoint = (phase, touch, count) => window.parent.postMessage(
					{ type: 'swipe-point', phase, x: touch.screenX, y: touch.screenY, count }, '*');
				// The page decides what the gesture is by the same rule (LOCK_AT in platform/swipe-gesture):
				// this copy only knows when to stop the frame scrolling under a drag.
				let swipeOrigin = null;
				let swipeLock = null;
				// A second finger makes it a pinch or a two-finger scroll for good: the page is told, and
				// lets it go, and the frame leaves it to the browser.
				document.addEventListener('touchstart', (e) => {
					swipeLock = e.touches.length > 1 ? 'scroll' : null;
					swipeOrigin = !inHorizontalScroller(e.target) ? e.touches[0] : null;
					if (swipeOrigin) sendPoint('start', swipeOrigin, e.touches.length);
				}, { passive: true });
				// Once it is a scroll the page has nothing more to do with it until it ends.
				document.addEventListener('touchmove', (e) => {
					const touch = e.touches[0];
					if (!swipeOrigin || !touch || swipeLock === 'scroll') return;
					const dx = touch.screenX - swipeOrigin.screenX;
					const dy = touch.screenY - swipeOrigin.screenY;
					if (!swipeLock && Math.hypot(dx, dy) >= 10)
						swipeLock = Math.abs(dx) > Math.abs(dy) ? 'drag' : 'scroll';
					if (swipeLock === 'scroll') return;
					if (swipeLock === 'drag' && e.cancelable) e.preventDefault();
					sendPoint('move', touch);
				}, { passive: false });
				document.addEventListener('touchend', (e) => {
					if (!swipeOrigin) return;
					swipeOrigin = null;
					sendPoint('end', e.changedTouches[0]);
				}, { passive: true });
				document.addEventListener('touchcancel', (e) => {
					if (!swipeOrigin) return;
					swipeOrigin = null;
					sendPoint('cancel', e.changedTouches[0]);
				}, { passive: true });

				// Pinch to zoom the message, as a phone's own mail app does: the app around it (its
				// toolbar, the subject, the reply bar) stays as it is, so the browser's zoom is off for
				// the page and this zooms the message alone, from fitted to ${MAX_ZOOM} times its size.
				// Zoomed in, it is wider than the frame and scrolls sideways in it (which is also what
				// stops a sideways drag paging the thread, above), and taller, so the frame grows and
				// the thread scrolls by as much as the point under the fingers moved down: it stays
				// under them. A double tap zooms in on where it lands, or back out.
				const zoomAt = (next, x, y, panX = 0, panY = 0) => {
					const before = scale;
					const pageX = window.scrollX + x;
					const pageY = window.scrollY + y;
					scale = Math.min(Math.max(next, 1), Math.max(1, ${MAX_ZOOM} / fit));
					applyScale();
					const ratio = scale / before;
					window.scrollTo(pageX * ratio - x - panX, window.scrollY);
					if (natural === undefined) measureNatural();
					const height = scaledHeight();
					reported = height;
					window.parent.postMessage({ type: 'zoom', height, shift: pageY * ratio - pageY - panY }, '*');
					return ratio;
				};
				let pinch = null;
				let animation = 0;
				const between = (a, b) => ({
					x: (a.clientX + b.clientX) / 2,
					y: (a.clientY + b.clientY) / 2,
					// Screen points for how far the fingers went: the frame moves under them as it zooms
					screenX: (a.screenX + b.screenX) / 2,
					screenY: (a.screenY + b.screenY) / 2,
					apart: Math.hypot(a.screenX - b.screenX, a.screenY - b.screenY),
				});
				document.addEventListener('touchstart', (e) => {
					cancelAnimationFrame(animation);
					if (e.touches.length === 2) {
						const at = between(e.touches[0], e.touches[1]);
						pinch = { ...at, scale };
					} else if (e.touches.length > 2) pinch = null;
				}, { passive: true });
				// Not passive: the browser would zoom the whole app with the same fingers. A finger
				// left down once the other lifts goes on panning, as the browser won't take it over.
				document.addEventListener('touchmove', (e) => {
					if (!pinch) return;
					if (e.cancelable) e.preventDefault();
					if (e.touches.length === 2) {
						const at = between(e.touches[0], e.touches[1]);
						zoomAt(pinch.scale * (at.apart / pinch.apart), at.x, at.y, at.screenX - pinch.screenX, at.screenY - pinch.screenY);
						Object.assign(pinch, { screenX: at.screenX, screenY: at.screenY });
					} else {
						const touch = e.touches[0];
						zoomAt(scale, touch.clientX, touch.clientY, touch.screenX - pinch.screenX, touch.screenY - pinch.screenY);
						Object.assign(pinch, { screenX: touch.screenX, screenY: touch.screenY });
					}
				}, { passive: false });
				document.addEventListener('gesturestart', (e) => e.preventDefault());

				const zoomTo = (target, x, y) => {
					const from = scale;
					const start = performance.now();
					const step = (now) => {
						const done = Math.min(1, (now - start) / 200);
						const ratio = zoomAt(from + (target - from) * (1 - (1 - done) ** 3), x, y);
						// The point zoomed around is where it was on screen, so lower in the grown frame
						y = (window.scrollY + y) * ratio - window.scrollY;
						if (done < 1) animation = requestAnimationFrame(step);
					};
					animation = requestAnimationFrame(step);
				};
				let tap = null;
				let lastTap = null;
				document.addEventListener('touchstart', (e) => {
					const touch = e.touches[0];
					tap = e.touches.length === 1 ? { x: touch.screenX, y: touch.screenY, t: e.timeStamp } : null;
					if (!tap) lastTap = null;
				}, { passive: true });
				document.addEventListener('touchmove', (e) => {
					const touch = e.touches[0];
					if (tap && Math.hypot(touch.screenX - tap.x, touch.screenY - tap.y) > 10) tap = null;
				}, { passive: true });
				// Not passive: a double tap is the zoom's, not a second click on what it landed on
				document.addEventListener('touchend', (e) => {
					if (pinch) {
						const left = e.touches[0];
						if (left) Object.assign(pinch, { screenX: left.screenX, screenY: left.screenY });
						else pinch = null;
						return;
					}
					if (!tap || e.touches.length) return;
					const touch = e.changedTouches[0];
					const second = lastTap && tap.t - lastTap.t < 300 &&
						Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 40;
					lastTap = second ? null : tap;
					tap = null;
					if (!second || e.target.closest?.('a, button, input, select, textarea, label, summary, [data-mail-date]')) return;
					if (e.cancelable) e.preventDefault();
					zoomTo(scale > 1.01 ? 1 : 2, touch.clientX, touch.clientY);
				}, { passive: false });
				document.addEventListener('touchcancel', () => {
					pinch = null;
					tap = null;
				}, { passive: true });
			<\/script>
		</body>
		</html>
	`
})

const THEME_CONFIG = {
  light: {
    background: '#FFFFFF',
    text: '#383838',
    button: '#F3F3F3',
    buttonHover: '#EDEDED',
    muted: '#7C7C7C',
    outline: '#E2E2E2',
    link: '',
  },
  dark: {
    background: '#171717',
    text: '#D4D4D4',
    button: '#2B2B2B',
    buttonHover: '#343434',
    muted: '#7A7A7A',
    outline: '#383838',
    link: '#6CB6FF',
  },
}
</script>
