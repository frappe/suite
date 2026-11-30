<template>
  <!-- A thread beside the open one (`beside`, on a phone) lies over it, off to its side, out of
       reach until a swipe makes it the open one. -->
  <div
    v-if="threadID"
    class="flex h-full flex-col overflow-hidden"
    :class="beside ? 'pointer-events-none absolute inset-0' : 'relative'"
    :inert="!!beside"
    :aria-hidden="beside ? 'true' : undefined"
  >
    <!-- Beside, the toolbar keeps its room unseen: the thread sits under the open one's, as it will
         once it is the open one. A wrapper, as the toolbar has more than one root. -->
    <div v-if="!readonly" class="contents" :class="{ invisible: beside }">
      <ThreadHeader
        :threads
        :threads-loading="threadsLoading"
        :thread
        :can-go-next="canGoNext"
        :remindable="replyReminder.remindable.value"
        :failed="loadFailed"
        @set-seen="setThreadSeen"
        @set-pinned="onSetPinned"
        @snooze="(until: string) => emit('snoozeThread', until)"
        @unsnooze="emit('unsnoozeThread')"
        @remind="remindReply"
        @archive-thread="emit('archiveThread')"
        @unarchive-thread="emit('unarchiveThread')"
        @move-thread="onMoveThread"
        @add-thread-to-mailbox="(mailboxId: string) => fileThread(mailboxId, true)"
        @remove-thread-from-mailbox="(mailboxId: string) => fileThread(mailboxId, false)"
        @set-spam-status="onSetSpamStatus"
        @delete-thread="emit('deleteThread')"
        @prev-thread="emit('prevThread')"
        @next-thread="emit('nextThread')"
        @print="printThread"
      />
    </div>
    <!-- A swipe (`swipe`, on a phone) pulls only the thread's own part — subject, messages,
		     reply bar — sideways under the finger, the toolbar above staying put, with the thread
		     it would go to beside it. Keyed per thread on mobile, so one opened from the list comes
		     in fresh, at the top. Desktop keys statically: switching threads never remounts. -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <div :key="isMobile ? threadID : 'thread'" class="flex h-full flex-col" :style="trackStyle">
        <!-- A phone sets each message on a card of its own, outlined on the page's own ground. -->
        <div ref="threadContainer" class="flex-1 overflow-y-auto">
          <!-- A thread that could not be fetched says so where it would have been, with a way to
                 ask again: sending the reader back to the list told them nothing. -->
          <LoadError
            v-if="loadFailed"
            :title="__('Couldn’t open this conversation')"
            :error="conversation.error"
            :retrying="conversation.isFetching"
            @retry="retryThread"
          >
            <Button variant="ghost" :label="__('Back')" @click="goToMailbox" />
          </LoadError>
          <!-- Until the thread's messages are in, from the list or fetched on their own (see
			     loadThread), the thread stands in outline: the pane is never a blank half. -->
          <MailThreadSkeleton v-else-if="!thread.length" />
          <!-- The composer window floats over the app, so while one is up the thread keeps a
			     little room under its last message — enough to scroll clear of a minimised bar
			     rather than ending beneath it. Not reserved otherwise, or every thread would
			     end in a gap explaining nothing. -->
          <!-- A draft with no conversation around it is given the pane: the column is pinned
			     to the scroller's height and the card grows to fill it, so the editor reaches the
			     bottom of the viewport rather than stopping at its own 24rem and leaving the rest
			     blank. The body scrolls inside the card past that. A reply draft under other mail
			     keeps its cap — there the thread is what scrolls. -->
          <div
            v-else
            class="space-y-2 sm:px-5 sm:pt-5"
            :class="{
              /* Clear of the reply island over the foot (48px over a 12px gap, and the
                   phone's own inset under it), with a gutter's gap to spare. */
              'pb-[calc(4.5rem+env(safe-area-inset-bottom))]': isMobile && !thread?.at(-1)?.draft,
              /* A draft last has no island under it: a gutter's gap, over the phone's inset. */
              'pb-[calc(1.5rem+env(safe-area-inset-bottom))]': isMobile && thread?.at(-1)?.draft,
              'sm:pb-24': isComposeWindowOpen(),
              'sm:pb-6': !isComposeWindowOpen(),
              'sm:flex sm:h-full sm:flex-col': isDraftAlone,
            }"
            :style="quickDraft ? { paddingBottom: `${quickCover + 12}px` } : undefined"
          >
            <!-- The subject heads the thread and scrolls with it, wrapping rather than cut short in
				     the toolbar, on a phone as on a desktop. A phone's padding puts it on the axis of
				     the messages' own px-3.5. No star here: each message carries its own, a lone one
				     too, on its card. -->
            <!-- Not over a draft that is the whole thread: its own Subject field says it, a line
				     below, and a heading there repeated it or read "[No subject]" mid-sentence. -->
            <!-- On a phone the subject heads the cards on the grey they sit on, with any other
                   folders the conversation is filed in under it. The top bar has no line, so the
                   space under its buttons is the gap: a small top keeps it to the list title's. -->
            <div v-if="thread?.length && !isDraftAlone" class="max-sm:px-4 max-sm:pb-2 max-sm:pt-1">
              <h1
                class="text-ink-gray-8 text-xl-semibold group/subject flex items-start gap-1 !leading-7"
                :class="hasStrip ? 'sm:pb-1' : 'sm:pb-2'"
              >
                <!-- break-words: an unbroken run (a long link, a code) wraps too. -->
                <!-- On a phone a long press copies it instead of the button (see subjectText):
                       the browser's own selection and callout would fight the press. -->
                <span
                  v-if="threadSubject"
                  ref="subjectText"
                  class="min-w-0 flex-1 break-words max-sm:select-none max-sm:[-webkit-touch-callout:none]"
                >
                  {{ threadSubject }}
                  <!-- A subject is what gets pasted into a ticket or a chat: a button for it after
                       its last word, shown on hover and always on a touch screen wider than a phone,
                       its kept room where nothing follows. align-top: as tall as the 28px line it
                       ends, it fills that line from its top and doesn't make it taller, centred on
                       the words. -->
                  <Button
                    v-if="!isMobile"
                    variant="ghost"
                    class="ml-1 align-top opacity-0 focus-visible:opacity-100 group-hover/subject:opacity-100 [@media(hover:none)]:opacity-100"
                    :tooltip="__('Copy subject')"
                    :aria-label="__('Copy subject')"
                    @click="copyToClipBoard(threadSubject)"
                  >
                    <template #icon>
                      <Copy class="icon" />
                    </template>
                  </Button>
                </span>
                <!-- A stand-in, not something anyone wrote: grey. -->
                <span v-else class="text-ink-gray-4 min-w-0 flex-1">{{ __('[No subject]') }}</span>
              </h1>
              <div
                v-if="isMobile && threadFolders.length"
                class="mt-2 flex flex-wrap items-center gap-1.5"
              >
                <Badge
                  v-for="folder in threadFolders"
                  :key="folder.id"
                  :label="folder.name"
                  :theme="folder.own ? 'blue' : 'gray'"
                />
              </div>
            </div>
            <!-- One wrapper's margin, so two strips aren't parted by twice the gap. It collapses with
                   the next row's margin, so it sets the gap below on its own, sized to read even with
                   the space above the strip, where the subject's line has slack of its own. -->
            <div v-if="hasStrip" class="space-y-2 max-sm:px-3 sm:mb-4">
              <ThreadStrip v-if="returned" :icon="noReply ? 'lucide-bell' : 'lucide-clock'">
                <span class="flex flex-wrap gap-x-2">
                  <span>{{ returnedText.text }}</span>
                  <span v-if="returnedText.detail" class="text-ink-gray-5">
                    {{ returnedText.detail }}
                  </span>
                </span>
                <template #actions>
                  <!-- Never narrower than its words: the strip's text gives way instead. -->
                  <Button
                    variant="ghost"
                    size="sm"
                    class="shrink-0"
                    :label="__('Remove from Reminders')"
                    @click="emit('clearReturned')"
                  />
                </template>
              </ThreadStrip>
              <ReplyReminderStrip
                v-if="replyReminder.remindAt.value"
                :remind-at="replyReminder.remindAt.value"
                @change="remindReply"
                @cancel="replyReminder.cancel"
              />
            </div>
            <!-- Rows carry their own date until a long thread's fold is opened; from then
				     a quiet header names each day and the rows keep only the clock. The new and
				     more-messages dividers are plain lines, as quiet as the rows around them. -->
            <template v-for="group in mailsByDay" :key="group.date">
              <!-- The first sits straight under the subject: its gap is there to part one day from
				     the last, and before the first day there is none. -->
              <div
                v-if="daysHeaded"
                class="text-ink-gray-5 text-sm-medium pb-1 max-sm:px-4"
                :class="{ 'pt-3': group !== mailsByDay[0] }"
              >
                {{ getFormattedDate(group.date) }}
              </div>
              <template v-for="mail in group.mails" :key="mail.name">
                <ThreadDivider
                  v-if="shouldShowUnseenMarker(mail.id)"
                  class="!text-ink-blue-6 max-sm:px-3 [&_.border-t]:border-[var(--outline-blue-3)]"
                  :message="unseenMessage"
                />

                <!-- The quiet line, with an icon that says the count opens. A phone keeps it
                       inside the cards' margin, its whole row tall enough to tap. -->
                <button
                  v-if="mail.name === firstMailOfCollapsedGroup"
                  class="text-ink-gray-5 hover:text-ink-gray-8 active:text-ink-gray-8 flex w-full cursor-pointer items-center transition-colors max-sm:px-3 max-sm:py-1.5"
                  data-fold
                  @click="expandFold"
                >
                  <span class="flex-1 border-t" />
                  <span class="flex items-center gap-1.5 px-2 py-1 text-xs">
                    <span class="lucide-chevrons-up-down size-3.5" aria-hidden="true" />
                    {{ foldLabel }}
                  </span>
                  <span class="flex-1 border-t" />
                </button>
                <!-- A draft that is popped out drops out of the thread entirely: it is being
						     written in the composer window, and it must be the card that goes, not
						     just the editor inside it — the wrapper carries the draft's own border,
						     padding and shadow, so hiding only its contents left an empty white
						     card sitting in the thread. -->
                <div
                  v-if="!collapsedMailNames.has(mail.name) && !isPoppedOut(mail)"
                  :data-mail-name="mail.name"
                  class="group/card"
                  :class="{
                    // A phone's card: inset from the screen's edges, outlined. A message alone
                    // has none, as on a desktop: it sits on the page, on the subject's axis.
                    'bg-surface-base mx-3 rounded-7 border px-3':
                      isMobile && (thread.length > 1 || mail.draft),
                    'px-4 pt-1': isMobile && thread.length === 1 && !mail.draft,
                    // Reading padding for open mail, slimmer rows for collapsed ones.
                    'pb-3.5 pt-2.5':
                      isMobile && (thread.length > 1 || mail.draft) && !isCollapsed(mail),
                    'pb-4': isMobile && thread.length === 1 && !mail.draft,
                    'py-2.5': isMobile && isCollapsed(mail),
                    // A phone's draft card opens at a tap anywhere, and answers it as a list row
                    // does (see pressDraft).
                    'bg-surface-gray-2': pressedDraft === mail.name,
                    'sm:rounded-7': thread.length > 1 || mail.draft,
                    // A collapsed row only holds one line — reading-card padding
                    // around it is what made the thread feel loose. A draft's card
                    // pads nothing: the composer insets its own rows, as in its window.
                    'sm:px-4 sm:py-3': thread.length > 1 && !mail.draft && !isCollapsed(mail),
                    // The list rows' hover, so a clickable row answers the cursor.
                    'sm:hover:bg-surface-gray-1 sm:px-4 sm:py-3':
                      thread.length > 1 && isCollapsed(mail),
                    'sm:border':
                      (thread.length > 1 && !mail.draft) || (mail.draft && dataTheme === 'dark'),
                    'cursor-pointer': isCollapsed(mail),
                    'sm:shadow-md': mail.draft && dataTheme === 'light',
                    'sm:flex sm:min-h-0 sm:flex-1 sm:flex-col': isDraftAlone,
                  }"
                  @click="mail.collapsed = false"
                  @pointerdown="pressDraft($event, mail.name, !!mail.draft)"
                  @pointerup="pressedDraft = null"
                  @pointercancel="pressedDraft = null"
                  @pointerleave="pressedDraft = null"
                >
                  <ComposeMailEditor
                    v-if="mail.draft && !isMobile"
                    v-model="mail.show"
                    :reload-mails="reload"
                    :mail-details="draftMails[mail.name]"
                    :show-sent="() => showSent(mail.name)"
                    :is-in-thread="true"
                    :fills-host="isDraftAlone"
                    @discard-mail="discardLocalDraft(mail.name)"
                    @reply="reply(getSourceMail(mail.name))"
                    @reply-all="replyAll(getSourceMail(mail.name))"
                    @forward="forward(getSourceMail(mail.name))"
                    @pop-out="(mailDetails: ComposeMailData) => popOutDraft(mailDetails)"
                  />

                  <DraftCard
                    v-else-if="mail.draft && isMobile"
                    :mail
                    :body="draftMails[mail.name]?.html_body"
                    :to="recipientsSummary(mail)"
                    :sender="draftSender(mail)"
                    :signature="signatureOf(mail.from_email)"
                    @open="popOutDraft(draftMails[mail.name])"
                    @discard="discardSavedDraft(mail)"
                  />

                  <template v-else-if="!mail.name.startsWith('draft')">
                    <!-- An expanded mail always needs the gap between header and body —
								     keying it on the preview alone left image-only mails (empty text
								     preview) flush. Collapsed rows keep the preview-keyed padding. -->
                    <!-- Open, the avatar grows down from the top while the name, date and actions
                           keep the folded row's 24px line: a 24px line and the 16px one under it
                           fill the 40px avatar, so nothing on that line moves as it opens. A phone's
                           avatar is 36px either way, centred on the two lines beside it, so it
                           neither grows nor moves. -->
                    <div
                      class="flex space-x-3"
                      :class="{
                        'cursor-pointer': mail !== lastMessage,
                        'items-center': isCollapsed(mail) && !isMobile,
                        'items-start': !isCollapsed(mail) || isMobile,
                        'pb-6': !isCollapsed(mail) && !isMobile,
                        'pb-4': !isCollapsed(mail) && isMobile,
                      }"
                      @click.stop="mail.collapsed = !mail.collapsed"
                    >
                      <Avatar
                        :label="getSenderInitial(mail)"
                        :image="mail.user_image"
                        :size="isMobile ? 'xl' : isCollapsed(mail) ? 'md' : '2xl'"
                        :class="[
                          // A phone's sender keeps one size, folded or open: 36px, which frappe-ui
                          // takes from a size class (an array, as its override reads one). It is
                          // centred on the two 44px lines beside it, name and preview or name and
                          // recipients, so it sits in one place either way.
                          isMobile && 'mt-1 size-9',
                          !isCollapsed(mail) && !isMobile && 'cursor-pointer',
                        ]"
                        @pointerdown="noteSenderCardPress(mail)"
                        @click="toggleSenderCard(mail, $event)"
                      />
                      <!-- Collapsed rows centre their two parts, as the open card's 24px first line
									     does, so nothing moves as it opens: baseline alignment set the actions
									     at a fraction of a pixel, and their icons blurred across a row. Name
									     and preview keep one baseline between them (see below). -->
                      <!-- min-w-0, not truncate: the flex item still shrinks so the
									     nested spans can ellipsize, but overflow stays visible — the
									     hover actions overhang this box and were clipped by it. -->
                      <div
                        class="flex min-w-0 flex-1 justify-between text-sm"
                        :class="{ 'items-center': isCollapsed(mail) && !isMobile }"
                      >
                        <div
                          class="flex truncate"
                          :class="
                            isCollapsed(mail) && !isMobile
                              ? /* h-5: on one baseline the smaller preview hangs 0.4px below the
                                     name, and the box grown by that sat the name higher than the
                                     open card's. Held to the name's 20px, it doesn't. */
                                'mr-3 h-5 flex-1 items-baseline space-x-3'
                              : isCollapsed(mail)
                                ? /* A phone's folded card: the time is on the name's line, so the
                                       preview under it runs the card's full width. */
                                  'flex-1 flex-col'
                                : 'mr-3 flex-col'
                          "
                        >
                          <!-- An open message's sender — avatar, name or address — opens a card
												     for them: who they are, and writing to them, keeping their address or
												     finding the rest of their mail. A folded row only opens. -->
                          <!-- Focus stays put on open: the first button taking it showed its
												     tooltip the moment the card appeared. -->
                          <div
                            class="flex min-w-0 items-center gap-2"
                            :class="{ 'h-6': !isCollapsed(mail) || isMobile }"
                          >
                            <Popover
                              trigger="manual"
                              :auto-focus="false"
                              :open="senderCardFor === mail.name"
                              @update:open="(open: boolean) => !open && (senderCardFor = null)"
                            >
                              <template #trigger>
                                <!-- As wide as the name and address, in a row of its own, so the
  												     empty space after the address doesn't open the card too; centred
  												     on that row's 24px line, as the date and actions are. -->
                                <div
                                  class="flex min-w-0 max-w-full items-center space-x-1.5"
                                  :class="{ 'cursor-pointer': !isCollapsed(mail) && !isMobile }"
                                  @pointerdown="noteSenderCardPress(mail)"
                                  @click="toggleSenderCard(mail, $event)"
                                >
                                  <span
                                    class="max-w-full shrink-0 truncate text-[15px] !font-semibold"
                                    :class="{
                                      /* A collapsed row is centered against the taller avatar, so
  														   whatever sets the text block's height decides where the name
  														   sits. The preview beside it states a 20px line box, matching
  														   the 20px hover actions that replace the timestamp — but a mail
  														   with no body has an empty preview, so the name's own 18.9px box
  														   set the height and the row rose ~1px under the cursor.
  														   The open card's name takes the same box, so its glyphs sit at
  														   the same height in both. */
                                      'leading-5': !isMobile,
                                    }"
                                  >
                                    {{ mail.from_name || mail.from_email }}
                                  </span>
                                  <!-- leading-4: 16px holds Inter's ~15.7px glyph box at 13px, so truncate's
  												     overflow-hidden keeps the descenders of a g or a p, and it still sits
  												     under the sender name beside it, so the row does not grow. Short of room it
  												     gives way and the name doesn't: who it's from matters more. -->
                                  <!-- Cut inside the brackets, so the closing one always shows:
  												     one span around the three, so no gap opens between them. -->
                                  <span
                                    v-if="!isMobile && !isCollapsed(mail)"
                                    class="text-ink-gray-5 flex min-w-0 leading-4"
                                  >
                                    <span class="shrink-0">&lt;</span>
                                    <span class="truncate">{{ mail.from_email }}</span>
                                    <span class="shrink-0">&gt;</span>
                                  </span>
                                </div>
                              </template>
                              <template #default="{ close }">
                                <SenderCard
                                  :name="mail.from_name || mail.from_email"
                                  :email="mail.from_email"
                                  :image="mail.user_image"
                                  :initial="getSenderInitial(mail)"
                                  :thread-id="threadID"
                                  @open="close()"
                                  @email="
                                    (close(), requestCompose({ to: [{ email: mail.from_email }] }))
                                  "
                                  @copy="(close(), copyToClipBoard(mail.from_email))"
                                  @view-all="(close(), viewAllFrom(mail.from_email))"
                                />
                              </template>
                            </Popover>
                            <!-- Unsubscribe, where the mail's List-Unsubscribe header offers it:
							     a quiet link after the sender, plainly a link without a button's
							     weight; once used, a word in lighter grey (see useUnsubscribe). -->
                            <span
                              v-if="!isCollapsed(mail) && offersUnsubscribe(mail)"
                              class="text-ink-gray-4 flex shrink-0 items-center gap-2 text-sm"
                            >
                              <span aria-hidden="true">·</span>
                              <span v-if="isUnsubscribed(mail)">{{ __('Unsubscribed') }}</span>
                              <button
                                v-else
                                type="button"
                                class="text-ink-gray-6 decoration-outline-gray-3 hover:text-ink-gray-8 underline underline-offset-2"
                                @click.stop="unsubscribe(mail)"
                              >
                                {{ __('Unsubscribe') }}
                              </button>
                            </span>
                            <span
                              v-if="isMobile && isCollapsed(mail)"
                              class="ml-auto flex shrink-0 pl-2"
                            >
                              <MailDate
                                :datetime="mail.received_at"
                                :format="daysHeaded ? 'clock' : 'thread'"
                              />
                            </span>
                          </div>
                          <!-- Same 13px truncate, same shaved descenders. Collapsed
											     mails keep just sender + preview — recipients belong to
											     the expanded reading view. A compact summary, not the
											     roster: two names carry the line, the rest fold into
											     "and x others" behind the chevron beside it. A draft not yet
											     addressed has no line: an empty one only left a gap. -->
                          <div
                            v-if="!isCollapsed(mail) && recipientsSummary(mail)"
                            class="flex items-center space-x-1.5 truncate"
                            :class="isMobile ? 'h-5 leading-5' : 'h-4 leading-4'"
                          >
                            <span class="truncate">
                              {{ recipientsSummary(mail) }}
                            </span>
                            <template v-if="!mail.draft">
                              <ChevronDown
                                v-if="isMobile"
                                class="text-ink-gray-6 mt-px h-3.5 w-3.5 shrink-0 rounded-1 transition-transform duration-200"
                                :class="{
                                  'rotate-180': showMailDetails === mail.name,
                                }"
                                @click.stop="
                                  showMailDetails =
                                    showMailDetails === mail.name ? undefined : mail.name
                                "
                              />
                              <MailDetailsPopover v-else :mail />
                            </template>
                          </div>
                          <!-- An open message dates itself on a line of its own, under who it is to,
                                 leaving the sender's line to who sent it; a draft says so there too. -->
                          <div v-if="!isCollapsed(mail)" class="mt-1 flex h-5 items-center gap-2">
                            <DraftBadge v-if="mail.draft" />
                            <MailDate :datetime="mail.received_at" />
                          </div>
                          <!-- A phone's folded row reads its first words under the sender's name. -->
                          <span
                            v-if="isCollapsed(mail) && isMobile"
                            class="text-ink-gray-5 h-5 truncate text-base leading-5"
                          >
                            {{ mail.preview }}
                          </span>
                          <!-- Desktop collapsed rows are one line: the preview rides
											     beside the name instead of on a row of its own.
											     leading-5 states a 20px box, the height of the hover
											     actions that replace the timestamp. The row is
											     avatar-tall, so it adds no height. -->
                          <span
                            v-if="isCollapsed(mail) && !isMobile"
                            class="text-ink-gray-7 min-w-0 flex-1 truncate leading-5"
                          >
                            {{ mail.preview }}
                          </span>
                        </div>
                        <!-- self-start suits the expanded card's two-line header; on a
										     collapsed row the block is centred, as the parent centres it. -->
                        <!-- A phone's folded card keeps its time on the name's line instead. -->
                        <div
                          v-if="!(isMobile && isCollapsed(mail))"
                          class="flex items-center space-x-1"
                          :class="{
                            // The open card's first line, the name's.
                            'h-6 self-start': !isCollapsed(mail) || isMobile,
                            /* No change of alignment on hover: the time stays (only
												   invisible) and keeps the block's height, so nothing beside
												   it moves by a fraction of a pixel. */
                          }"
                        >
                          <!-- The timestamp yields to the actions on hover, but keeps its room:
											     it turns invisible rather than leaving, and on a folded row the
											     actions sit over its place, right-aligned. Taken out, the preview
											     beside it widened on hover and cut off somewhere else. min-w-15
											     holds the two actions where the time is shorter than they are. -->
                          <div
                            class="relative flex items-center"
                            :class="{
                              'sm:min-w-15 sm:justify-end': isCollapsed(mail) && !isMobile,
                            }"
                          >
                            <!-- flex, not a bare span: MailDate's own mr-1 doesn't
											     count inside an inline wrapper, and the gap between
											     time and actions went with it. The time's line box is
											     trimmed to its capitals and baseline: it has no
											     descenders, so in a full line box it sat high, and the
											     star centred on that box read lower than the time. -->
                            <span
                              v-if="!isMobile && isCollapsed(mail)"
                              class="flex [&_div]:[text-box:trim-both_cap_alphabetic]"
                              :class="{
                                'sm:group-hover/card:invisible sm:group-has-[[data-state=open]]/card:invisible':
                                  isCollapsed(mail),
                              }"
                            >
                              <MailDate
                                :datetime="mail.received_at"
                                :format="daysHeaded ? 'clock' : 'thread'"
                              />
                            </span>
                            <!-- h-5: the 28px ghost buttons overhang the padding
											     instead of growing the one-line row on hover. -->
                            <div
                              v-if="!isMobile && !readonly"
                              :class="
                                isCollapsed(mail)
                                  ? 'absolute right-0 top-1/2 hidden h-5 -translate-y-1/2 items-center gap-1 sm:group-hover/card:flex sm:group-has-[[data-state=open]]/card:flex'
                                  : thread.length > 1 || mail.draft
                                    ? 'isolate flex gap-1'
                                    : /* A message alone has no card around it: its edge is
                                           the column's, so its icons stand out by their padding
                                           to line up with the toolbar's above. */
                                      'isolate flex gap-1 sm:-mr-1.5'
                              "
                            >
                              <MailActions
                                :mailbox
                                :mail
                                :is-collapsed="false"
                                :show-reply-all="showReplyAll(mail)"
                                :pop-out-draft
                                :reply
                                :reply-all
                                :forward
                                :reload-mails="handleReload"
                                :drop-mail
                                :thread="thread"
                                :hide-star="isCollapsed(mail)"
                                :body-view="bodyViews[mail.name]"
                                @set-flagged="onSetFlagged"
                                @toggle-as-sent="toggleAsSent(mail)"
                                @sync-unseen="handleSyncUnseen"
                                @move-mail="
                                  (m: Mail, target: string) => emit('moveMail', m, target)
                                "
                                @mark-mail-spam="
                                  (m: Mail, spam: boolean) => emit('markMailSpam', m, spam)
                                "
                                @delete-mail="(m: Mail) => emit('deleteMail', m)"
                                @print="printMail"
                              />
                            </div>
                          </div>
                          <!-- A folded row's star keeps the far right, always there, hollow or filled, as
												     the list's rows keep theirs: shown only on hover, it either moved the
												     time when it came or left a gap beside it while it was away. h-5 for
												     the same reason as the actions: the button overhangs rather than
												     growing the row. -->
                          <!-- A phone's open card: More, Reply and the star, as a desktop's. -->
                          <!-- isolate: each button's grown hit area lies under the buttons (see
                               MailActions), so a tap on one's own box is never its neighbour's.
                               32px buttons, 4px apart. -->
                          <div
                            v-if="isMobile && !isCollapsed(mail) && !readonly"
                            class="isolate -mr-2 flex items-center gap-1"
                          >
                            <MailActions
                              :mailbox
                              :mail
                              :draft-mail="draftMails[mail.name]"
                              :is-collapsed="isCollapsed(mail)"
                              :show-reply-all="showReplyAll(mail)"
                              :pop-out-draft
                              :reply
                              :reply-all
                              :forward
                              :reload-mails="handleReload"
                              :drop-mail
                              :thread="thread"
                              :body-view="bodyViews[mail.name]"
                              @set-flagged="onSetFlagged"
                              @toggle-as-sent="toggleAsSent(mail)"
                              @sync-unseen="handleSyncUnseen"
                              @move-mail="(m: Mail, target: string) => emit('moveMail', m, target)"
                              @mark-mail-spam="
                                (m: Mail, spam: boolean) => emit('markMailSpam', m, spam)
                              "
                              @delete-mail="(m: Mail) => emit('deleteMail', m)"
                              @print="printMail"
                            />
                          </div>
                          <div
                            v-if="isCollapsed(mail) && !readonly && !mail.draft && !isMobile"
                            class="flex h-5 items-center"
                          >
                            <Button
                              variant="ghost"
                              :tooltip="mail.flagged ? __('Unstar') : __('Star')"
                              :aria-label="mail.flagged ? __('Unstar') : __('Star')"
                              @click.stop="onSetFlagged(mailCopyIds(mail), !mail.flagged)"
                            >
                              <template #icon>
                                <Star
                                  :style="mail.flagged ? FLAGGED_STAR_STYLE : undefined"
                                  class="icon"
                                />
                              </template>
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <MailDetails
                      v-if="!isCollapsed(mail) && showMailDetails === mail.name"
                      :mail
                      class="mb-4"
                    />

                    <!-- The decision the conversation waits on, under the sender it asks
										     about and above what they wrote, in their newest message. Outside the
										     folded body, so a message folded as read still shows it. It answers
										     for every unknown sender in the thread. -->
                    <ScreenerThreadBanner
                      v-if="mail.name === screenerMail"
                      :class="isCollapsed(mail) ? 'mt-3' : 'mb-4'"
                      :senders="screenedSenders"
                      :domains="trustableDomains(screenedSenders.map((sender) => sender.email))"
                      @allow="allowSenders()"
                      @allow-one="(email: string) => allowSenders([email])"
                      @allow-domain="(domain: string) => allowDomain(domain)"
                      @deny="denySenders()"
                    />
                    <!-- Drawn the first time the message opens, and kept: a folded row's frame
                         was mounted, and laid out, for a body nobody looked at. -->
                    <div v-if="openedNames.has(mail.name)" v-show="!isCollapsed(mail)">
                      <!-- Styled as the new-sender bar is: a blocked sender's mail is the
										     other side of the same decision. -->
                      <div
                        v-if="!readonly && isSenderBlocked(mail.from_email)"
                        class="bg-surface-gray-1 mb-4 flex items-center gap-3 rounded-6 px-3 py-2"
                        role="region"
                        :aria-label="__('Blocked sender')"
                      >
                        <Ban class="text-ink-gray-5 size-4 shrink-0" />
                        <div class="text-p-sm text-ink-gray-8 min-w-0 flex-1">
                          <span class="!font-medium">{{ mail.from_name || mail.from_email }}</span>
                          {{ __('is on your') }}
                          <button
                            type="button"
                            class="underline underline-offset-2"
                            @click="openSettings('mail.inbox', 'screened-senders')"
                          >
                            {{ __('block list') }}</button
                          >{{ __('. Their mail goes to Junk.') }}
                        </div>
                        <Button
                          class="shrink-0"
                          variant="outline"
                          :label="__('Unblock')"
                          @click="unblockEmailAddressSubmit(mail.from_email)"
                        />
                      </div>
                      <!-- This message's remote content, offered back here rather than once
										     for the thread: the images are in this message, and whether to load
										     them is a question about its sender. -->
                      <HiddenImagesBanner
                        v-if="hiddenImagesByMail.has(mail.name)"
                        class="mb-3"
                        :images="hiddenImagesByMail.get(mail.name)!"
                        @show="showImagesOf(mail)"
                      />
                      <CalendarInviteBanner
                        v-if="!readonly && !isCollapsed(mail) && icsAttachment(mail)"
                        :key="`invite-${mail.name}`"
                        :attachment="icsAttachment(mail)"
                        :account="scopeAccountId"
                      />
                      <UndeliveredBanner
                        v-if="!readonly && !isCollapsed(mail) && undelivered.get(mail.id)"
                        :key="`undelivered-${mail.name}`"
                        :submission="undelivered.get(mail.id)!"
                        :account="scopeAccountId"
                      />
                      <DeliveryStatusBanner
                        v-if="showsDsnCard(mail)"
                        :key="`dsn-${mail.name}`"
                        :email-id="mail.id"
                        :account="scopeAccountId"
                        :sent-mailbox="mailboxIds.sent"
                        @loaded="dsnCardRendered[mail.name] = $event"
                      />
                      <div
                        v-if="mail.has_body === 0 && unreadable.has(mail.id)"
                        class="text-ink-gray-5 flex items-center gap-2 py-2 text-sm"
                        role="alert"
                      >
                        {{ __('This message couldn’t be loaded.') }}
                        <Button variant="ghost" size="sm" @click="readBodies([mail.id])">
                          {{ __('Try again') }}
                        </Button>
                      </div>
                      <div
                        v-else-if="mail.has_body === 0"
                        class="text-ink-gray-5 flex items-center gap-2 py-2 text-sm"
                        role="status"
                      >
                        <LoaderCircle class="size-3.5 animate-spin" aria-hidden="true" />
                        {{ __('Loading message') }}
                      </div>
                      <template v-else-if="!dsnReplacesBody(mail)">
                        <EmailContent
                          v-if="hasHtmlContent(mail.html_body)"
                          :content="mail.html_body"
                          :block-images="isBlocked(mail) || heldBeside.has(mail.name)"
                          :highlight="isMatch(mail) ? searchTerm : ''"
                          :sent-at="offersEvents(mail) ? mail.received_at : undefined"
                          :as-sent="bodyViews[mail.name] === 'asSent'"
                          @pick-date="createEventAt(mail, $event)"
                          @adaptable="(adaptable: boolean) => onBodyAdaptable(mail, adaptable)"
                        />

                        <!-- font-sans is the system stack, not Inter: the preset leaves
										     fontFamily.sans alone and puts InterVar on <html> instead. So this is
										     deliberately off the variable font — and text-base's 420 then has no
										     face to land on, which CSS resolves upward to the system Medium,
										     rendering the body bolder than everything around it. font-normal pins
										     it to Regular. -->
                        <PlainTextBody
                          v-else
                          :text="getPlainTextBody(mail)"
                          :term="isMatch(mail) ? searchTerm : ''"
                          :sent-at="offersEvents(mail) ? mail.received_at : undefined"
                          class="font-sans !font-normal text-base !leading-5 sm:text-sm"
                          @pick-date="createEventAt(mail, $event)"
                        />
                        <!-- Cut to keep the conversation quick to open; the rest is a click away,
                             and a reply or a print reads it whole on its own. -->
                        <button
                          v-if="mail.clipped"
                          type="button"
                          class="text-ink-gray-6 hover:text-ink-gray-8 mt-3 text-sm underline underline-offset-2"
                          @click.stop="viewEntireMessage(mail)"
                        >
                          {{ __('View entire message') }}
                        </button>
                      </template>

                      <div v-if="filteredAttachments(mail).length" class="mt-8 max-sm:mt-6">
                        <div
                          v-if="zippableAttachments(mail).length > 1"
                          class="text-ink-gray-5 mb-3 flex items-center gap-1.5 text-sm"
                        >
                          <span>
                            {{ __('{0} attachments', [String(filteredAttachments(mail).length)]) }}
                          </span>
                          <span aria-hidden="true">·</span>
                          <button
                            class="hover:text-ink-gray-8 disabled:opacity-70"
                            :disabled="downloadingZipMail === mail.name"
                            :title="__('Download all')"
                            :aria-label="__('Download all')"
                            @click.stop.prevent="downloadAttachmentsAsZip(mail)"
                          >
                            <LoaderCircle
                              v-if="downloadingZipMail === mail.name"
                              class="h-3.5 w-3.5 animate-spin"
                            />
                            <Download v-else class="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <!-- A file to a card, with its size: a phone's run the width, one to a row;
                               a desktop's keep a set width and wrap. -->
                        <div :class="isMobile ? 'space-y-2' : 'flex flex-wrap gap-2'">
                          <AttachmentCapsule
                            v-for="(attachment, idx) in filteredAttachments(mail)"
                            :key="idx"
                            :file-name="attachment.filename"
                            :blob-i-d="attachment.blob_id"
                            :type="attachment.type"
                            :account="scopeAccountId"
                            row
                            :size="Number(attachment.size) || undefined"
                            :class="{ 'w-64': !isMobile }"
                            @click.stop.prevent="
                              openAttachment(filteredAttachments(mail), Number(idx))
                            "
                          />
                        </div>
                      </div>

                      <!-- Under the message rather than inside its body: the chips are about the
                             message, not part of what was written. A message alone has no card
                             edge to set them off from the Reply row below, so it takes the room. -->
                      <MessageReactions
                        v-if="!mail.draft"
                        :reactions="reactionsOn(mail)"
                        :own-emails="ownEmails"
                        :readonly="readonly"
                        :refusal="mail.cannot_react"
                        class="mt-4"
                        :class="{ 'sm:mb-5': thread.length === 1 }"
                        @react="(emoji: string) => react(mail, emoji)"
                      />
                    </div>
                  </template>
                </div>

                <!-- Stands in for the card while the reply is being written in the composer
						     window, so the conversation still shows there is a draft in it — and offers
						     the way back. Same border, radius and horizontal padding as the card it
						     replaces, so it keeps the thread's rhythm and its text lines up with the
						     messages above; only the vertical padding is slimmer, because it is a line
						     about a message rather than a message. v-else-if, so it appears only where
						     the card was withheld; the collapsed test tells that reason from this one. -->
                <div
                  v-else-if="!collapsedMailNames.has(mail.name)"
                  class="text-ink-gray-8 rounded-7 border px-5 py-3 text-sm"
                >
                  {{ __('This draft is open in another window.') }}
                  <button
                    class="text-ink-blue-6 cursor-pointer font-medium hover:underline"
                    @click="showDraftInThread()"
                  >
                    {{ __('Edit here instead') }}
                  </button>
                </div>
              </template>
            </template>

            <!-- A phone answers from an island floating over the screen's foot, as compose's tools
                   do, so a reply opens on the same shape: a field that starts a reply to the newest
                   message, then Reply All and Forward. The wrapper lets taps through to the mail
                   beside the island. -->
            <div
              v-if="!readonly && thread.length && !thread?.at(-1)?.draft && isMobile"
              v-show="!quickDraft"
              ref="replyIsland"
              class="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
            >
              <div
                class="bg-surface-elevation-2 pointer-events-auto flex h-12 items-center gap-1 rounded-full border p-1 shadow-xl"
              >
                <Button
                  variant="ghost"
                  size="lg"
                  class="text-ink-gray-5 !text-md-medium min-w-0 flex-1 !justify-start !rounded-full"
                  :label="replyLabel"
                  @click="replyToNewest"
                >
                  <template #prefix>
                    <Reply class="size-5 shrink-0" />
                  </template>
                </Button>
                <Button
                  v-for="action in replyForwardActions.filter((action) => action.icon !== Reply)"
                  :key="action.label"
                  variant="ghost"
                  size="lg"
                  class="shrink-0 !rounded-full"
                  :aria-label="action.label"
                  @click="action.onClick"
                >
                  <template #icon>
                    <component :is="action.icon" class="size-5" />
                  </template>
                </Button>
              </div>
            </div>
            <div
              v-else-if="!readonly && thread.length && !thread?.at(-1)?.draft"
              class="flex items-center space-x-2"
            >
              <Button
                v-for="action in replyForwardActions"
                :key="action.label"
                :icon-left="action.icon"
                :label="action.label"
                :tooltip="action.tooltip"
                variant="outline"
                @click="action.onClick"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
    <QuickReply
      v-if="isMobile && quickDraft && draftMails[quickDraft]"
      :key="quickKey"
      :mail-details="draftMails[quickDraft]"
      :reload-mails="reloadAfterQuickReply(threadID)"
      :show-sent="() => showSent()"
      @close="closeQuickReply"
      @expand="expandQuickReply"
      @cover="(px: number) => (quickCover = px)"
    />
    <SendMail
      v-if="focusedDraft"
      ref="composeWindow"
      v-model="showSendModal"
      start-expanded
      :mail-details="draftMails[focusedDraft]"
      @reload-mails="reload"
      @discard-mail="discardLocalDraft(focusedDraft)"
      @discard-started="dropPoppedOutDraft()"
    />
    <AttachmentViewer
      v-model="showAttachmentViewer"
      :attachments="attachments"
      :initial-index="attachmentIndex"
      :account="scopeAccountId"
    />
  </div>

  <div v-else class="h-full overflow-hidden p-5">
    <div class="bg-surface-gray-1 flex h-full items-center justify-center rounded-4">
      <div class="flex flex-col items-center space-y-3">
        <NoMails class="text-ink-gray-2 h-16 w-16" />
        <p class="text-ink-gray-4">
          {{ __('Select an email to view the conversation.') }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onLongPress } from '@vueuse/core'
import { Avatar, Badge, Button, Popover, toast } from 'frappe-ui'
import {
  Ban,
  ChevronDown,
  Copy,
  Download,
  Forward,
  LoaderCircle,
  Reply,
  ReplyAll,
  Star,
} from 'lucide-vue-next'
import {
  computed,
  inject,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
  watchEffect,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import {
  api,
  client,
  useMutation,
  useQuery,
  writesSettled,
  type InputOf,
  type OutputOf,
} from '@/api'
import { useNewEventDialog } from '@/apps/calendar'
import AttachmentCapsule from '@/apps/mail/components/AttachmentCapsule.vue'
import AttachmentViewer from '@/apps/mail/components/AttachmentViewer.vue'
import CalendarInviteBanner from '@/apps/mail/components/CalendarInviteBanner.vue'
import ComposeMailEditor from '@/apps/mail/components/ComposeMailEditor.vue'
import DeliveryStatusBanner from '@/apps/mail/components/DeliveryStatusBanner.vue'
import DraftBadge from '@/apps/mail/components/DraftBadge.vue'
import EmailContent from '@/apps/mail/components/EmailContent.vue'
import HiddenImagesBanner from '@/apps/mail/components/HiddenImagesBanner.vue'
import NoMails from '@/apps/mail/components/Icons/NoMails.vue'
import LoadError from '@/apps/mail/components/LoadError.vue'
import MailActions from '@/apps/mail/components/MailActions.vue'
import MailDate from '@/apps/mail/components/MailDate.vue'
import MailDetails from '@/apps/mail/components/MailDetails.vue'
import MailDetailsPopover from '@/apps/mail/components/MailDetailsPopover.vue'
import MailThreadSkeleton from '@/apps/mail/components/MailThreadSkeleton.vue'
import MessageReactions from '@/apps/mail/components/MessageReactions.vue'
import DraftCard from '@/apps/mail/components/mobile/DraftCard.vue'
import QuickReply from '@/apps/mail/components/mobile/QuickReply.vue'
import PlainTextBody from '@/apps/mail/components/PlainTextBody.vue'
import ReplyReminderStrip from '@/apps/mail/components/ReplyReminderStrip.vue'
import ScreenerThreadBanner from '@/apps/mail/components/Screener/ScreenerThreadBanner.vue'
import SenderCard from '@/apps/mail/components/SenderCard.vue'
import SendMail from '@/apps/mail/components/SendMail.vue'
import ThreadDivider from '@/apps/mail/components/ThreadDivider.vue'
import ThreadHeader from '@/apps/mail/components/ThreadHeader.vue'
import ThreadStrip from '@/apps/mail/components/ThreadStrip.vue'
import UndeliveredBanner from '@/apps/mail/components/UndeliveredBanner.vue'
import { openComposePage, type PendingCompose } from '@/apps/mail/composables/composeHandoff'
import { liftToastsOver } from '@/apps/mail/composables/phoneBarsAway'
import {
  closeComposeWindow,
  composeWindowDraft,
  isComposeWindowOpen,
} from '@/apps/mail/composables/useComposeWindow'
import { useMessageReactions } from '@/apps/mail/composables/useMessageReactions'
import { useReplyReminder } from '@/apps/mail/composables/useReplyReminder'
import { trustableDomains, useScreener } from '@/apps/mail/composables/useScreener'
import { useThreadReload } from '@/apps/mail/composables/useThreadReload'
import { SETTLE_MS, type ThreadSwipe } from '@/apps/mail/composables/useThreadSwipe'
import { useUnsubscribe } from '@/apps/mail/composables/useUnsubscribe'
import { FLAGGED_STAR_STYLE } from '@/apps/mail/constants'
import { getAttachmentsZipUrl } from '@/apps/mail/resources'
import { isMailRoute } from '@/apps/mail/router'
import type {
  Attachment,
  BodyView,
  ComposeMailData,
  Identity,
  Mail,
  Mailbox,
  MailboxData,
  MailCopy,
  Recipient,
  ScreenedAddress,
  Thread,
} from '@/apps/mail/types'
import {
  analyzeRemoteAssets,
  commitAfterUndo,
  composeOfDraft,
  copyToClipBoard,
  decodeHtmlEntities,
  downloadUrlAsFile,
  getFormattedDate,
  getGroupedRecipients,
  hasHtmlContent,
  isMac,
  isOverlayPresent,
  matchesScreenedValue,
  plainTextToHtml,
  raiseError,
  raiseToast,
  shouldIgnoreKeypress,
} from '@/apps/mail/utils'
import { provideAccountScope } from '@/apps/mail/utils/accountScope'
import {
  mailSearchRoute,
  useComposeMail,
  useDiscardingDrafts,
  useListReload,
  useScreenSize,
  useSettings,
  useTheme,
  useUndo,
} from '@/apps/mail/utils/composables'
import { containEmailHtml } from '@/apps/mail/utils/containEmailHtml'
import {
  fillContent,
  holdsContent,
  keepContents,
  mailOf,
  readContents,
  type OpenInput,
} from '@/apps/mail/utils/conversationContent'
import { useMinuteClock } from '@/apps/mail/utils/datetime'
import { eventFromMail } from '@/apps/mail/utils/eventFromMail'
import {
  byCopyId,
  copiesBeside,
  isMailSeen,
  mailCopies,
  mailCopyIds,
} from '@/apps/mail/utils/mailCopies'
import type { NamedDate } from '@/apps/mail/utils/mailDates'
import { getSenderInitial } from '@/apps/mail/utils/participants'
import { printMessages, type PrintedMessage } from '@/apps/mail/utils/printMail'
import { isReceived } from '@/apps/mail/utils/receivedMail'
import { useRemoteImageRule } from '@/apps/mail/utils/remoteImages'
import { returnedStrip } from '@/apps/mail/utils/snoozeTimes'
import { submissionRow } from '@/apps/mail/utils/submission'
import type { SwipeOffset } from '@/apps/mail/utils/swipeGesture'
import {
  foldedNames,
  holdNewestOpen,
  isCollapsed as isCollapsedIn,
  lastMessageOf,
  nextFoldBatch,
  stillFolded,
} from '@/apps/mail/utils/threadFolding'
import { UNIFIED_ROUTE, UNIFIED_THREAD_ROUTE } from '@/apps/mail/utils/unifiedFolders'
import { appDocumentTitle, usePageTitle } from '@/platform/page-meta'
import { translate as __ } from '@/platform/translation'

const {
  mailbox,
  threadID,
  threads,
  threadsLoading,
  listed,
  canGoNext,
  returned,
  noReply,
  snoozedAt,
  returnedAt,
  readonly,
  // Explicit default: Vue casts an absent Boolean prop to `false`, so this cannot be left to a
  // `?? !readonly` fallback — every caller that didn't pass it would silently stop marking read.
  marksSeen = true,
  swipe,
  beside,
  account,
  landOn,
} = defineProps<{
  mailbox: string
  threadID?: string
  threads: string[]
  // The list those ids come from is still on its way (see ThreadHeader).
  threadsLoading?: boolean
  // The conversation's row as the list holds it: read again, it has the conversation read again.
  listed?: Thread
  // The message to open on, for a search: its newest match (see scrollToLanding).
  landOn?: string
  canGoNext?: boolean
  // In Reminders, as its row says: the strip under the subject offers to take it out.
  returned?: boolean
  // Back because nobody replied, not from a snooze.
  noReply?: boolean
  // When a snooze it came back from was set, and when it came back, while those are kept.
  snoozedAt?: string | null
  returnedAt?: string | null
  // The thread's owning account, when it isn't the active one (All Inboxes opens
  // cross-account threads without switching): the pane and everything inside it —
  // folder menus, reply identities, screened-sender banners — act as this account
  // via the provided scope (see utils/accountScope).
  account?: string
  // Read-only thread (e.g. the Screener): renders the messages but hides every action — the thread
  // toolbar, per-message actions, the block banner and the reply/forward bar — and never marks read.
  readonly?: boolean
  /** Marks the conversation seen on open. On by default; a view that only previews can opt out. */
  marksSeen?: boolean
  /** Where a swipe has the thread, on a phone (see useThreadSwipe). */
  swipe?: ThreadSwipe
  /**
   * Drawn beside the open thread, that way, for a swipe to bring in (see ThreadSlot): it looks as it
   * will open, and does nothing of its own until it is the open one — it marks nothing read, takes
   * no keys, names no page, and leaves the pane where it is.
   */
  beside?: SwipeOffset
}>()
const emit = defineEmits([
  'reloadMails',
  'setSpamStatus',
  'archiveThread',
  'unarchiveThread',
  'deleteThread',
  'setSeen',
  'setFlagged',
  'setPinned',
  'snoozeThread',
  'unsnoozeThread',
  'clearReturned',
  'moveThread',
  'addThreadToMailbox',
  'removeThreadFromMailbox',
  'prevThread',
  'nextThread',
  'syncUnseen',
  'moveMail',
  'markMailSpam',
  'deleteMail',
])
const { isMobile } = useScreenSize()

// The phone's draft card being pressed. A press on one of its own buttons (⋯) is the button's, so
// the card stays as it is. Set from the pointer: `:active:not(:has(button:active))` still shaded
// the card for a press on ⋯ on a phone.
const pressedDraft = ref<string | null>(null)
const pressDraft = (event: PointerEvent, name: string, isDraft: boolean) => {
  const onButton = event.target instanceof Element && !!event.target.closest('button')
  if (isMobile.value && isDraft && !onButton) pressedDraft.value = name
}
// The open thread sits at 0 and the next a page to its right, all moved as far as the finger has
// taken them; let go, they glide the rest of the way.
const trackStyle = computed(() => {
  const dx = swipe?.dx ?? 0
  if (!beside && !dx && !swipe?.settling) return undefined
  return {
    transform: `translateX(calc(${(beside ?? 0) * 100}% + ${dx}px))`,
    transition: swipe?.settling ? `transform ${SETTLE_MS}ms ease-out` : undefined,
  }
})
// Everything a sender has sent — the sender card's View all, as its Recent list is.
const viewAllFrom = (email: string) =>
  router.push(mailSearchRoute(scopeAccountId.value, { from: email }))
const { requestCompose } = useComposeMail()
// The open message whose sender card is showing, if any.
// A thread is starred while any message in it is, as the Starred folder reads it.
const senderCardFor = ref<string | null>(null)
// A second click on the sender closes their card. The press lands outside the card, which closes
// it before the click arrives, so whether it was open is read on the press: otherwise the click
// found it shut and opened it again.
let senderCardWasOpen = false
const noteSenderCardPress = (mail: Mail) => {
  senderCardWasOpen = senderCardFor.value === mail.name
}
const toggleSenderCard = (mail: Mail, event: MouseEvent) => {
  if (isCollapsed(mail) || isMobile.value) return
  event.stopPropagation()
  senderCardFor.value = senderCardWasOpen ? null : mail.name
  senderCardWasOpen = false
}
const { openSettings } = useSettings()
const dayjs = inject('$dayjs')
// The pane acts as the thread's owning account (the active one unless the `account`
// prop says otherwise) — provided so ThreadHeader's folder menus and the reply
// editors below resolve the same account.
const scope = provideAccountScope(() => account)
const { accountId: scopeAccountId, identities, screenedAddresses, mailboxIds } = scope

// A sender is "blocked" when screened with the Spam action (their mail goes to Junk) — either by their
// exact address or by a blocked '@domain' entry covering them.
const isSenderBlocked = (email: string) =>
  !!screenedAddresses.value.data?.some(
    (a: ScreenedAddress) => a.action === 'Spam' && matchesScreenedValue(email, a.email),
  )

// Whose remote images stay back until the reader opts in (see useRemoteImageRule).
const { blocksImagesFrom } = useRemoteImageRule(scope)
const shouldBlockImages = (mail: { from_email: string }) => blocksImagesFrom(mail.from_email)
const { dataTheme } = useTheme()
const route = useRoute()
const router = useRouter()
const threadContainerRef = useTemplateRef('threadContainer')

// On a phone the subject has no copy button: holding it copies it. The copy waits for the finger
// to lift, since browsers write to the clipboard only from a gesture, and the hold's timer isn't
// one; a buzz tells the reader the hold took.
onLongPress(
  useTemplateRef<HTMLElement>('subjectText'),
  () => isMobile.value && navigator.vibrate?.(10),
  {
    onMouseUp: (_duration, _distance, isLongPress) => {
      const subject = thread.value[0]?.subject
      if (isLongPress && isMobile.value && subject) copyToClipBoard(subject)
    },
  },
)

const draftMails = reactive<{
  [key: string]: ComposeMailData
}>({})
const user = inject('$user')
const mailsByDay = computed(() => {
  const groups: { date: string; mails: Mail[] }[] = []
  for (const mail of thread.value || []) {
    const day = dayjs(mail.received_at).format('YYYY-MM-DD')
    const last = groups.at(-1)
    if (last && last.date === day) last.mails.push(mail)
    else groups.push({ date: day, mails: [mail] })
  }
  return groups
})
// A thread is read row by row, each row dated, until it is long enough to fold and its fold is
// opened: then the reader is going through all of it, and a header for each day reads quicker
// than the same date on every row. Desktop, more than one day, and grouping by date on.
const daysHeaded = computed(
  () =>
    !isMobile.value &&
    mailsByDay.value.length > 1 &&
    !!user.data.group_by_date &&
    !isFolding.value &&
    foldedNames(thread.value || []).length > 0,
)

// The expanded header's second line: "to Pushkar", "to Pushkar and Neha", "to Pushkar,
// Rushabh and Neha", "to Pushkar, Rushabh and 2 others". First names only — the full
// roster with addresses is behind the chevron beside it.
// The expanded header's second line: "to Pushkar", "to Pushkar and Neha", "to Pushkar,
// Rushabh and Neha", "to Pushkar, Rushabh and 2 others". First names only — the full
// roster with addresses is behind the chevron beside it.
const recipientsSummary = (mail: Mail) => {
  const ordered = [...mail.recipients].sort(
    (a, b) => Number(b.type === 'To') - Number(a.type === 'To'),
  )
  const names = ordered.map((r: Recipient) => (r.display_name || r.email).split(' ')[0])
  if (!names.length) return ''
  if (names.length === 1) return __('to {0}', [names[0]])
  if (names.length === 2) return __('to {0} and {1}', [names[0], names[1]])
  if (names.length === 3) return __('to {0}, {1} and {2}', names)
  return __('to {0}, {1} and {2} others', [names[0], names[1], String(names.length - 2)])
}

const collapsedMailNames = computed(() => stillFolded(foldedAway.value, thread.value || []))
// The messages unread when the reader came to them, on opening or as they arrived: what "N new
// messages" and the fold's unread count go by. Opening marks them read, and the conversation read
// again says so (B27); the marker stays where they began.
const newToReader = reactive(new Set<string>())
const noteNewToReader = (mails: Mail[]) =>
  mails.forEach((mail) => !mail.draft && !isMailSeen(mail) && newToReader.add(mail.id))
const isNewHere = (mail: Mail) => !mail.draft && (newToReader.has(mail.id) || !isMailSeen(mail))
const isSomeSeen = computed(() => (thread.value || []).some((m) => !isNewHere(m)))
const unseenCount = computed(() => (thread.value || []).filter(isNewHere).length)

// A draft that is the whole thread — opened from Drafts, nothing above it to read.
const isDraftAlone = computed(() => thread.value.length === 1 && !!thread.value[0]?.draft)
const firstUnseenMail = computed(() => thread.value?.find(isNewHere)?.id)
const unseenMessage = computed(() =>
  unseenCount.value === 1
    ? __('1 new message')
    : __('{0} new messages', [String(unseenCount.value)]),
)
const shouldShowUnseenMarker = (id: string) =>
  isSomeSeen.value && firstUnseenMail.value && id == firstUnseenMail.value

// Bail to the list the thread was opened from — the merged folder list on
// its thread route, the mailbox list otherwise.
const goToMailbox = () =>
  router.push(
    route.name === UNIFIED_THREAD_ROUTE
      ? { name: UNIFIED_ROUTE, params: { folder: route.params.folder }, query: route.query }
      : { name: 'mail-mailbox', params: { mailbox }, query: route.query },
  )

// The messages on screen, built from the conversation (see `conversation` below) and synced in place
// as it is read again.
const thread = ref<Mail[]>([])

// A reminder if nobody replies to what you sent here: set from the toolbar, shown under the subject.
const replyReminder = useReplyReminder(
  () => scopeAccountId.value,
  () => threadID,
  () => thread.value ?? [],
  () => mailboxIds.value.sent,
)
// "Today" moves on at midnight in a thread left open.
const now = useMinuteClock()
const returnedText = computed(() =>
  returnedStrip(noReply, snoozedAt, returnedAt, replyReminder.lastSentAt.value, now.value),
)
// Picked from a menu, which has closed by the time a refusal comes back: it says why in a toast.
const hasStrip = computed(() => !readonly && (returned || !!replyReminder.remindAt.value))
const remindReply = (at: string) => replyReminder.remind(at).catch(raiseError)
// Use the same messages as the heading: a directly opened thread may never occur in the list.
usePageTitle(() =>
  threadID && thread.value.length && !beside
    ? appDocumentTitle(thread.value[0].subject || __('[No subject]'), 'Mail')
    : '',
)
// The conversation as this view opens it (see utils/conversationContent): the index of every message
// it shows and the content of the open ones. It is the pane's one source, opened or not from the
// list: a row's messages only summarise it. Read ahead of a click for the rows a reader is likely
// to open next, so opening those is instant.
const openInput = (): OpenInput | false => {
  if (!threadID) return false
  const input: OpenInput = {
    account: scopeAccountId.value,
    thread_id: threadID,
    view: mailbox || null,
  }
  // Found by a search, it opens on the message found, even folded away in a flood.
  if (mailbox === 'search' && landOn) input.match = landOn
  return input
}
const conversation = useQuery(api.mail.threads.open, openInput)
type Opened = OutputOf<typeof api.mail.threads.open>
// The conversation as last read: as it opened, or read again since (see readAgain), whichever came
// in last. What the pane is built from.
const latest = shallowRef<Opened>()
watch(
  () => conversation.data,
  (opened) => (latest.value = opened),
  { immediate: true },
)
// Read the conversation again while it is open, as the list is (a push, a poll, a write): its index,
// without the content of the messages it opens on, which the reader holds already. A message new
// since has its content read as it shows (see readBodies). Sent in full each time, that was up to
// 2 MB of bodies a push.
const readAgain = async (): Promise<Opened | undefined> => {
  const input = openInput()
  if (!input) return undefined
  const fresh = await client.query(api.mail.threads.open, { ...input, contents: false })
  if (fresh.thread_id === threadID) latest.value = fresh
  return fresh
}
const folderNames = computed(
  () =>
    new Map<string, string>(
      (scope.mailboxes.value.data ?? []).map((folder: MailboxData) => [folder.id, folder._name]),
    ),
)
watch(
  () => [latest.value, conversation.error],
  () => {
    const opened = latest.value
    if (opened) keepContents(scopeAccountId.value, opened.messages)
    // A thread that is gone, its mail deleted or moved out of reach, has nothing to show: back to
    // the list, which drops its row. One that could not be fetched stays, to say so (loadFailed).
    if (
      conversation.status === 'success' &&
      opened &&
      opened.thread_id === threadID &&
      !opened.index.length
    ) {
      if (beside) return
      goToMailbox()
      emit('reloadMails')
    } else if (opened?.index.length) rederive()
  },
)
const loadFailed = computed(() => !!conversation.error && !thread.value.length)
const retryThread = () => void conversation.refetch().catch(() => {})
const threadSubject = computed(() => {
  const opened = latest.value
  return opened && opened.thread_id === threadID
    ? (opened.subject ?? '')
    : (thread.value[0]?.subject ?? '')
})

// Content lands after the header it belongs to: in place, so a message being read stays as it is.
// Its recipients came with it, and with them who a reply goes to and whether Reply all is offered.
const fill = (mail: Mail) => {
  const bare = mail.has_body === 0
  fillContent(scopeAccountId.value, mail)
  if (bare && mail.has_body !== 0)
    mail.groupedRecipients = getGroupedRecipients(mail.recipients, false)
}
watchEffect(() => thread.value.forEach(fill))
// The messages whose content could not be read: the read failed, or came back without them (gone
// since the conversation was read). Each says so, with a way to ask again, rather than loading on.
const unreadable = reactive(new Set<string>())
const readBodies = (ids: string[]) => {
  ids.forEach((id) => unreadable.delete(id))
  return readContents(scopeAccountId.value, ids)
    .then(() =>
      ids
        .filter((id) => !holdsContent(scopeAccountId.value, id))
        .forEach((id) => unreadable.add(id)),
    )
    .catch(() => ids.forEach((id) => unreadable.add(id)))
}
// A message on screen with no content yet, as one brought out of the fold is, is read.
watch(
  () =>
    thread.value.filter((mail) => mail.has_body === 0 && !collapsedMailNames.value.has(mail.name)),
  (bare) => {
    const asked = bare.filter((mail) => !unreadable.has(mail.id))
    if (asked.length) void readBodies(asked.map((mail) => mail.id))
  },
)
// The messages whose body has been drawn once: kept drawn, folded or not.
const openedNames = reactive(new Set<string>())
watchEffect(() => thread.value.forEach((mail) => !isCollapsed(mail) && openedNames.add(mail.name)))
// What a reply, a forward or a print quotes is the whole message, not the part the view cut.
const withWholeBody = async (mail: Mail) => {
  if (mail.clipped || mail.has_body === 0)
    await readContents(scopeAccountId.value, [mail.id], { full: true })
  fill(mail)
  return mail
}
const viewEntireMessage = (mail: Mail) => void withWholeBody(mail).catch(raiseError)

// Where else the conversation is filed, under its subject on a phone: every folder its mail sits in
// but the one it was opened from, which the Back button names, and Sent and Drafts, which only say
// that you wrote some of it. The built-in folders first, in grey; your own after them, in blue.
const threadFolders = computed(() => {
  const ids = new Set(
    thread.value
      .filter((mail) => !mail.draft)
      .flatMap((mail) => mail.mailboxes.map((b) => b.mailbox_id)),
  )
  for (const skipped of [mailbox, mailboxIds.value.sent, mailboxIds.value.drafts])
    if (skipped) ids.delete(skipped)
  return (scope.mailboxes.value.data ?? [])
    .filter((folder: MailboxData) => ids.has(folder.id))
    .map((folder: MailboxData) => ({ id: folder.id, name: folder._name, own: !folder.role }))
    .sort((a, b) => Number(a.own) - Number(b.own))
})

// Mails optimistically removed from the pane (per-message trash/junk/delete) whose request is still in
// flight. The server still returns them for a moment, so any re-derive — our own reload, the 30s poll,
// or the new-mail socket — would otherwise re-add them here. Cleared when the open thread changes.
const removedMailIds = new Set<string>()
const {
  isHeld: isHeldDraft,
  heldDrafts,
  takeRestoredDraft,
  holdDraft,
  releaseDraft,
} = useDiscardingDrafts()
// A discard undone from this thread puts the draft back here as soon as it is let back — the list it
// reads from has not changed, only what it leaves out. Only that draft is added: rebuilding the whole
// thread would take away a reply being written in it, and a draft let back elsewhere is none of
// this thread's business.
watch(heldDrafts, (now, before) => {
  const released = [...before].filter((id) => !now.has(id))
  const source = sourceMessages() ?? []
  // A quick reply's draft is saved while it is written, and the list never reads it: it is let back
  // before the rows have it. They are read again and bring it, as a phone's drafts follow the rows
  // (see syncWithSource). Without, it waited for the next sync, the list's own reload being Drafts'
  // and Sent's.
  if (
    isMobile.value &&
    threadID &&
    !beside &&
    released.some((id) => !source.some((mail) => mail.id === id))
  )
    emit('reloadMails')
  const shown = new Set(thread.value.map((mail: Mail) => mail.id))
  const back = transformThreadMails(source).filter(
    (mail) => released.includes(mail.id) && !shown.has(mail.id),
  )
  if (!back.length) return
  back.forEach(populateDraftMails)
  // Put in its place by date, the rest left as they are: a reply begun since is not saved yet and
  // has no date, so it stays after, where it was being written.
  const next = [...thread.value]
  for (const mail of back) {
    const at = next.findIndex(
      (other: Mail) => !other.received_at || other.received_at > mail.received_at,
    )
    next.splice(at === -1 ? next.length : at, 0, mail)
  }
  thread.value = next
})
const transformThreadMails = (mails: Mail[]) =>
  mails
    // Read-only views (the Screener) pass an explicit message list that isn't scoped to a mailbox.
    .filter((mail) => readonly || (!removedMailIds.has(mail.id) && filterRelevantMails(mail)))
    .flatMap((mail) =>
      !isHeldDraft(mail.id)
        ? [
            {
              ...mail,
              groupedRecipients: getGroupedRecipients(mail.recipients, false),
              collapsed: isMailSeen(mail),
              show: true,
            },
          ]
        : [],
    )

// The conversation's messages, built from its index and what content is held (matched to the
// current thread so a stale read from a previously opened thread is ignored).
const sourceMessages = (): Mail[] | undefined => {
  const opened = latest.value
  if (!opened || opened.thread_id !== threadID) return undefined
  // Its open messages' content first, so they are built whole rather than filled in after.
  keepContents(scopeAccountId.value, opened.messages)
  return opened.index.map((entry) =>
    mailOf(scopeAccountId.value, opened.thread_id, entry, folderNames.value),
  )
}
// A thread opened from Drafts is opened for its draft, and one opened from a search for its newest
// match (`landOn`): it is shown where that message is, not at the top of the conversation, which
// could be screens above it. Once per opening, on its first load — a reload while writing must not
// pull the page about. A draft that is the whole thread already has the pane.
let landsPending = true
// The words the search found the thread by, marked in the message it opens on.
const searchTerm = computed(() =>
  mailbox === 'search'
    ? (
        ((Array.isArray(route.query.text) ? route.query.text[0] : route.query.text) ?? '') ||
        ''
      ).trim()
    : '',
)
const isMatch = (mail: Mail) => !!landOn && mailCopyIds(mail).includes(landOn)
// The message the pane opens on, unfolded: undefined while it can't be told yet, null for the top.
const landingMail = (data: Mail[]): Mail | null | undefined => {
  if (landOn) {
    const match = data.find(isMatch)
    if (!match) return undefined
    match.collapsed = false
    foldedAway.value = foldedAway.value.filter((name) => name !== match.name)
    return match
  }
  // A search's match comes with its row, which can arrive after the thread (opened from the command
  // palette, or on a reload): it waits for it rather than settling on the top.
  if (mailbox === 'search') return undefined
  // On a fresh page the folders can arrive after the thread, and until then it can't be told
  // whether this is Drafts — so it waits for them rather than deciding it isn't.
  if (!mailboxIds.value.drafts) return undefined
  if (mailbox !== mailboxIds.value.drafts) return null
  const draft = data.find((mail) => mail.draft)
  return draft && data.length > 1 ? draft : undefined
}
// The mail above it keeps growing for a moment — an HTML body is drawn in a frame that takes its
// height once it loads — so one scroll left it pushed back below the fold. It is held in view
// while the page settles, and let go the moment the reader scrolls or reaches for the page.
// Returns whether it could — opened from Drafts, the thread can arrive as the draft alone, with the
// mail it answers landing a moment later, and until then there is nothing above it to scroll past.
const scrollToLanding = (data: Mail[]): boolean => {
  const landing = landingMail(data)
  if (landing === undefined) return false
  if (landing === null || landing === data[0]) return true
  // The pane is drawn after the thread loads, so its scroller is looked for once it is.
  nextTick(() => {
    const container = threadContainerRef.value
    if (!container) return
    const reveal = () =>
      container
        .querySelector(`[data-mail-name="${CSS.escape(landing.name)}"]`)
        ?.scrollIntoView({ block: 'start' })
    const growth = new ResizeObserver(reveal)
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown']
    const letGo = () => {
      growth.disconnect()
      clearTimeout(timer)
      events.forEach((type) => container.removeEventListener(type, letGo))
    }
    const timer = setTimeout(letGo, 2000)
    events.forEach((type) => container.addEventListener(type, letGo, { passive: true }))
    if (container.firstElementChild) growth.observe(container.firstElementChild)
    reveal()
  })
  return true
}
watch(
  () => [mailboxIds.value.drafts, landOn],
  () => {
    if (landsPending && thread.value.length && scrollToLanding(thread.value)) landsPending = false
  },
)
// The account's folders have been read, or could not be: a pane on a failed read goes on without
// them, as it always did.
const foldersIn = computed(() => {
  const folders = scope.mailboxes.value
  return !!folders.data || !!folders.error
})
const loadThread = () => {
  if (!threadID) return
  const source = sourceMessages()
  // Its conversation is on its way: built when it lands (see the watch on it).
  if (!source?.length) return
  // Which of the conversation's mail a view shows goes by the account's folders (see
  // filterRelevantMails), and a pane reads them a moment after it mounts. Decided before they were
  // in, a thread opened from Spam on a phone, where every opening mounts its pane, was not known to
  // be in Spam: its mail was hidden as junk and the pane went back to the list. It is built when
  // they land (see the watch on foldersIn).
  if (!readonly && !foldersIn.value) return
  const data = transformThreadMails(source)
  if (!data.length) {
    if (beside) return
    goToMailbox()
    emit('reloadMails')
    return
  }
  thread.value = data
  noteNewToReader(data)
  setCollapsedGroup(data)
  if (landsPending && scrollToLanding(thread.value)) landsPending = false

  // Opening a draft from the list puts it in the thread, so a composer window still holding that
  // same draft would be a second editor on it — two copies saving over each other, which is how
  // the pair in the screenshot came to disagree. The window gives it up; the thread has it now.
  // Skipped while the window is this thread's own pop-out, or reloading would shut the window the
  // reader is typing in. Asked of the rows being loaded rather than of `showSendModal` alone, which
  // says only that a window was opened from this pane at some point and stays true across a move to
  // another conversation.
  const held = composeWindowDraft()
  if (!beside && held && data.some((mail: Mail) => mail.id === held) && !data.some(isPoppedOut))
    closeComposeWindow()
  data.forEach((mail) => {
    if (mail.draft) {
      mail.groupedRecipients = getGroupedRecipients(mail.recipients, false)
      populateDraftMails(mail)
    }
  })

  // Opening a thread marks every message in the whole conversation read — including copies in other
  // mailboxes (e.g. Sent) that aren't shown in this view. The Screener included: reading there is
  // still reading, and leaving it unread left the "waiting to be screened" dot burning after you had
  // looked and simply not decided yet.
  markSeen(source)
}
const markSeen = (source: Mail[]) => {
  if (marksSeen && !beside && source.flatMap(mailCopies).some((copy) => !copy.seen))
    setThreadSeen(true)
}
// Brought in by a swipe, it is read now, as one opened from the list is
watch(
  () => beside,
  (now) => {
    if (now) return closeQuickReply()
    const source = sourceMessages()
    if (source?.length) markSeen(source)
  },
)

// Mark the whole conversation seen/unseen — every message across all mailboxes, not just the ones
// shown in this view — so the seen state stays consistent (opening reads all; Mark as Unread unreads
// all). Persisted via the parent (list + server) WITHOUT mutating the displayed messages, so the
// "unread from here" marker survives reopening. The ids are the conversation's own, whether or not
// the list holds its row.
const setThreadSeen = (seen: boolean) => {
  const ids = (sourceMessages() ?? thread.value).flatMap(mailCopyIds)
  emit('setSeen', seen, ids)
}

// "Mark Unread from Here": mark the given messages unseen in the displayed list and the fallback
// cache, so the unread-from-here marker appears immediately and survives reopening a fallback thread
// (whose source is the cache, not the parent's list data).
const handleSyncUnseen = (ids: string[]) => {
  // Every copy, or the one in Sent would still count the message read (see isMailSeen).
  const markUnseen = (copy: MailCopy) => {
    if (ids.includes(copy.id)) copy.seen = 0
  }
  thread.value.flatMap(mailCopies).forEach(markUnseen)
  emit('syncUnseen', ids)
}

// A reply that arrives while the thread is open (picked up by a background list reload) is appended
// in place. Re-deriving would clobber unsaved inline drafts, so only the genuinely new messages are
// added — after the last message, so the in-progress reply stays at the bottom.
const syncWithSource = (source = sourceMessages()) => {
  if (!source?.length) return

  // Refresh existing mails' mailbox membership, screening and star from the list (e.g. after a move,
  // a sender accepted or a row starred from the list, or an undo), in place so unsaved inline drafts
  // and collapse state survive.
  // Found by any of its copies: a reply to yourself is shown as its Sent copy until it is delivered,
  // and the list leads with the delivered one from then on. It is the same message, kept as the
  // one card it has, not added as a second.
  const freshByCopy = byCopyId(source)
  thread.value.forEach((mail) => {
    const found = freshByCopy.get(mail.id)
    if (!found) return
    const { message: fresh, copy } = found
    // Folders and star are each copy's own, so they come from the copy this card is: taken from the
    // delivered copy, the Sent one claimed the Inbox, and an Undo of its trash put it back there,
    // out of Sent (see mailCopies).
    mail.mailboxes = copy.mailboxes
    // Waiting again after an undo: a decision made here no longer holds, so the banner returns.
    mail.unscreened = fresh.unscreened
    // A star set or cleared from the list row, or on another device, reaches the open thread.
    mail.flagged = copy.flagged
    // Read or unread elsewhere: the mark follows, and what is open stays open (B27).
    mail.seen = copy.seen
    mail.pinned_in = fresh.pinned_in
    // A reaction landing on a message already open. It comes with the copy actions have to reach.
    mail.reactions = fresh.reactions
    mail.duplicates = copiesBeside(fresh, mail.id)
  })

  // On a phone a thread's drafts are cards, not editors: the reply being written is the quick reply,
  // which is not in the thread. So while none is open they follow the rows, as a reload would show
  // them. A reply saved on the compose page, or by a quick reply left behind, reaches the server's
  // list only after the rows the reader came back to, and was missing until a reload.
  if (isMobile.value && !quickDraft.value) {
    const draftIds = (mails: Mail[]) =>
      mails
        .flatMap((mail) => (mail.draft ? [mail.id] : []))
        .sort()
        .join()
    if (draftIds(transformThreadMails(source)) !== draftIds(thread.value)) return loadThread()
  }

  // Mail deleted elsewhere, or moved out of what this view shows, leaves the pane. A draft stays: it may
  // be the reply being written here, whose own copy the server has not caught up with (B27).
  const present = new Set(transformThreadMails(source).flatMap(mailCopyIds))
  const gone = thread.value.filter(
    (mail) =>
      !mail.draft &&
      !mail.name.startsWith('draft') &&
      !mailCopyIds(mail).some((id) => present.has(id)),
  )
  if (gone.length) thread.value = thread.value.filter((mail) => !gone.includes(mail))

  // Append any newly-arrived messages, before the drafts at the bottom. Drafts are excluded: the only draft
  // that belongs in an open thread is the one being composed locally (tracked as a `draft:` item whose
  // saved id isn't known here), so a draft returning from a background reload would otherwise be
  // mistaken for a new message and spawn a duplicate, blank compose editor.
  const existing = new Set(thread.value.flatMap(mailCopyIds))
  const additions = transformThreadMails(source).filter(
    (mail) => !existing.has(mail.id) && !mail.draft,
  )
  if (!additions.length) return
  noteNewToReader(additions)
  // Arrivals leave the reader's place alone: the message being read stays open under them, and
  // the fold hides what it hid — still open, if it was opened. Each goes where its date puts it
  // among the messages: a message delivered late is not the newest. The newest goes after the last
  // message, not before the first draft: a draft put aside earlier in the conversation keeps its
  // place, and placed before it, a reply just sent landed above the messages it answered.
  holdNewestOpen(thread.value)
  for (const mail of additions) {
    const later = thread.value.findIndex(
      (other: Mail) => !other.draft && !!other.received_at && other.received_at > mail.received_at,
    )
    const last = thread.value.findLastIndex((other: Mail) => !other.draft)
    thread.value.splice(later === -1 ? last + 1 : later, 0, mail)
  }
  if (landsPending && scrollToLanding(thread.value)) landsPending = false
}
// Fresh rows for the open thread without a rebuild: the list's, when it holds the thread, or else
// the thread's own fetch. They are synced in place when they land (see rederive), so a message the
// reader opened stays open. With no thread open, there is only the list to ask.
const refreshInPlace = () => {
  emit('reloadMails')
  if (threadID) void conversation.refetch().catch(() => {})
}
// A reply sent from the pane, shown as sent while the composer is still up (see `showSent` in
// useComposeMail): the thread is asked for on its own, which is one short call where the list's
// reload is the whole folder, and the reply takes the composer's place the moment the send is done.
// In place, as an arrival is: a rebuild folded the message being answered away under the reply.
// `draft` is the reply's card; a phone's quick reply has none, and is done with once the thread
// it was written in has the sent mail.
const showSent = async (draft?: string) => {
  const opened = threadID
  const reread = opened ? await conversation.refetch().catch(() => undefined) : undefined
  // The list catches up behind.
  emit('reloadMails')
  // The reader has moved on, while the send was out or since: the pane is another thread's now,
  // and the reply's card went with the thread it was written in.
  if (draft ? !thread.value.some((mail: Mail) => mail.name === draft) : threadID !== opened) return
  if (draft) dropDraftCard(draft)
  if (reread?.index.length) syncWithSource()
  // A forward leaves for a thread of its own: sent from a draft that was the whole pane, it leaves
  // nothing here to show.
  if (!thread.value.length) goToMailbox()
}
// The mail the "more messages" divider hides, settled when the thread loads and emptied when the
// divider opens it (see stillFolded for what it hides as the thread changes).
const foldedAway = ref<string[]>([])
const isFolding = computed(() => collapsedMailNames.value.size > 0)
const resetCollapsedGroup = () => (foldedAway.value = [])
const setCollapsedGroup = (data: Mail[]) => (foldedAway.value = foldedNames(data, landOn))
// "N more messages", and how many of them are unread: a flood folds unread mail too.
const foldLabel = computed(() => {
  const folded = thread.value.filter((mail) => collapsedMailNames.value.has(mail.name))
  const unread = folded.filter(isNewHere).length
  return unread
    ? __('{0} more messages · {1} unread', [String(folded.length), String(unread)])
    : __('{0} more messages', [String(folded.length)])
})
// The fold gives up its oldest messages a batch at a time (see nextFoldBatch), and the reader's place
// holds: the fold, and the newest messages under it, stay where they were on screen.
const expandFold = () => {
  const batch = new Set(nextFoldBatch(thread.value, collapsedMailNames.value))
  const container = threadContainerRef.value
  const fold = container?.querySelector<HTMLElement>('[data-fold]')
  const before = fold?.getBoundingClientRect().top
  foldedAway.value = foldedAway.value.filter((name) => !batch.has(name))
  void readBodies(thread.value.filter((mail) => batch.has(mail.name)).map((mail) => mail.id))
  if (!container || before === undefined || !collapsedMailNames.value.size) return
  void nextTick(() => {
    const after = container.querySelector<HTMLElement>('[data-fold]')?.getBoundingClientRect().top
    if (after !== undefined) container.scrollTop += after - before
  })
}
const firstMailOfCollapsedGroup = computed(
  () => thread.value?.find((m) => collapsedMailNames.value.has(m.name))?.name ?? null,
)
// The messages a mailbox view shows: junked and trashed mail only in its own folder. The list's rows
// are built by the same rule on the server (`visible_in_mailbox`), so a change here is one there.
// Junk shows the mail in its folder as well as the mail marked junk: another mail client, or a
// filter, files mail there without marking it, and going by the mark alone left such a thread with
// nothing to show, so its row could not be opened.
const filterRelevantMails = (mail: Mail) => {
  if (mailbox === 'search') return true
  const mailboxes = mail.mailboxes.map((m) => m.mailbox_id)
  const { trash, junk } = mailboxIds.value
  if (mailbox === trash) return mailboxes.includes(trash)
  if (mailbox === junk) return !!mail.junk || mailboxes.includes(junk)
  return !mailboxes.includes(trash) && !mail.junk
}

// Unsubscribing from a list (see useUnsubscribe): offered on mail you received, never in Junk, nor
// while the Screener is asking about its sender — its No blocks inside Suite only, and unsubscribing
// would tell a stranger the address is read.
const {
  offers: offersUnsubscribe,
  isUnsubscribed,
  unsubscribe,
} = useUnsubscribe(
  () => scopeAccountId.value,
  () => (readonly ? [] : thread.value),
  (mail) =>
    isReceived(mail, mailboxIds.value.sent) &&
    !mail.junk &&
    mailbox !== mailboxIds.value.junk &&
    !screenedSenders.value.some(
      (sender) => sender.email.toLowerCase() === (mail.from_email || '').toLowerCase(),
    ),
)

// ── Screener prototype ──────────────────────────────────────────────────────────────────────────
// With a Screener variant on, a screened thread opens here like any other. It carries a banner with
// the verdict, and the thread's own actions decide it too: reply, star or a move to any folder but
// Junk (Trash included) allows the sender; Junk denies them. Off, the Screener page owns all of this.
const screener = useScreener()
// Senders decided from this pane: the banner drops at once, before the moved messages come back.
// The senders this thread is waiting on, each with the name they wrote as, in the order they first
// wrote. A sender decided anywhere — here, on the list, through an action — drops out at once, and an
// Undo brings them back (see useScreener).
const screenedSenders = computed(() => {
  if (readonly || !screener.isActive(scopeAccountId.value)) return []
  const senders = new Map<string, { email: string; name: string }>()
  for (const mail of thread.value)
    for (const email of screener.waitingSenders(mail, scopeAccountId.value))
      if (!senders.has(email.toLowerCase()))
        senders.set(email.toLowerCase(), { email, name: mail.from_name })
  return [...senders.values()]
})
// The message the screener's question sits in: the newest one from a sender the thread waits on
// that is drawn, or, when a long thread has folded all theirs away, its newest message, so the
// question is never out of sight. Never a draft, which draws a composer, nor a card in a window.
const screenerMail = computed(() => {
  if (!screenedSenders.value.length) return undefined
  // A card that draws a message, not a draft (a composer on a desktop) or one popped out to a window.
  const drawn = (mail: Mail) =>
    !collapsedMailNames.value.has(mail.name) &&
    !isPoppedOut(mail) &&
    !mail.draft &&
    !mail.name.startsWith('draft')
  const theirs = thread.value.findLast(
    (mail) => drawn(mail) && screener.waitingSenders(mail, scopeAccountId.value).length,
  )
  return (theirs ?? thread.value.findLast(drawn))?.name
})

// Remote content is withheld from senders not yet trusted, and offered back in each message that
// holds some (see HiddenImagesBanner).
// A sender allowed from here is trusted at once: their images load without waiting for the rules to
// be read again. Once the rules are read again they say who is trusted — an Undo, or a failed
// acceptance, takes the trust back.
const imagesShownIn = ref(new Set<string>())
const trustedHere = ref(new Set<string>())
watch(
  () => threadID,
  () => {
    imagesShownIn.value = new Set()
    trustedHere.value = new Set()
  },
)
const showImagesOf = (mail: Mail) =>
  (imagesShownIn.value = new Set([...imagesShownIn.value, mail.name]))
const trustHere = (email: string) =>
  (trustedHere.value = new Set([...trustedHere.value, email.toLowerCase()]))
const domainOf = (email?: string) => `@${(email ?? '').split('@').pop()?.toLowerCase()}`
const isBlocked = (mail: Mail) =>
  !imagesShownIn.value.has(mail.name) &&
  !trustedHere.value.has(mail.from_email?.toLowerCase()) &&
  !trustedHere.value.has(domainOf(mail.from_email)) &&
  shouldBlockImages(mail)
// How many remote images each message holds back, for the messages that hold anything back.
const hiddenImagesByMail = computed(() => {
  const held = new Map<string, number>()
  for (const mail of thread.value.filter(isBlocked)) {
    const assets = analyzeRemoteAssets(mail.html_body)
    if (assets.hasRemote) held.set(mail.name, assets.images)
  }
  return held
})
// Beside the open thread nothing remote loads, even from trusted senders: a tracker would report it
// read before it is opened. Only messages that hold remote content are held, so the rest are
// drawn as they will open and need not be drawn again when the thread comes in.
const heldBeside = computed(() =>
  beside
    ? new Set(
        thread.value
          .filter((mail) => !isBlocked(mail) && analyzeRemoteAssets(mail.html_body).hasRemote)
          .map((mail) => mail.name),
      )
    : new Set<string>(),
)
// A verdict changes who is trusted, and an accepted sender's images load: read the rules again.
watch(screener.version, () =>
  screenedAddresses.value
    .refetch()
    .then(() => (trustedHere.value = new Set()))
    .catch(() => {}),
)

const asScreenable = (senders: { email: string }[]) =>
  senders.map((sender) => ({ from_email: sender.email, unscreened: 1 as const }))

// Yes: every waiting sender, or the one picked from the arrow beside it. They are trusted here at
// once, so their images load without waiting for the rules to be read again.
const allowSenders = async (emails = screenedSenders.value.map((sender) => sender.email)) => {
  if (!emails.length) return
  emails.forEach(trustHere)
  await screener.allow(emails, { account: scopeAccountId.value })
  reload()
}

// From the arrow beside Yes: trust one of the waiting senders' domains, everyone who writes from it.
const allowDomain = async (domain: string) => {
  trustHere(domain)
  await screener.allow([domain], {
    account: scopeAccountId.value,
    message: __('{0} marked as trusted', [domain.slice(1)]),
  })
  reload()
}

// No is a move to Junk, and reads like one: the thread leaves at once rather than losing its bar
// first and its place in the list a beat later. The whole thread goes, the mail of senders already
// known included, as it would on any other move to Junk.
const denySenders = async () => {
  const emails = screenedSenders.value.map((sender) => sender.email)
  if (!emails.length) return
  const mails = (sourceMessages() ?? thread.value).flatMap(mailCopies).map((copy) => ({
    id: copy.id,
    mailbox_ids: copy.mailboxes.map((mailbox) => mailbox.mailbox_id),
    junk: copy.junk,
  }))
  goToMailbox()
  await screener.deny(emails, { account: scopeAccountId.value, mails })
  emit('reloadMails')
}

// Junk is the one refusal. A move anywhere else, Trash included, is an ordinary move: the move
// itself accepts the thread's senders, and its Undo takes that back (see useThreadActions).
const onMoveThread = (to: string) => {
  if (screenedSenders.value.length && to === mailboxIds.value.junk) return denySenders()
  emit('moveThread', to)
}

// Every star in the pane — the thread's and each message's — lands here. The pane shows it at once
// rather than when the list next comes back, and starring a screened thread accepts its senders; the
// toast's Undo unstars it again, here and on the server (see useScreener).
const onSetFlagged = (ids: string[], flagged: boolean) => {
  syncFlagged(ids, flagged)
  emit('setFlagged', ids, flagged)
  const senders = flagged ? screenedSenders.value : []
  if (!senders.length) return
  senders.forEach((sender) => trustHere(sender.email))
  screener.acceptWithUndo(
    asScreenable(senders),
    () => {
      syncFlagged(ids, false)
      emit('setFlagged', ids, false)
    },
    scopeAccountId.value,
  )
}

const onSetSpamStatus = (spam: boolean) =>
  spam && screenedSenders.value.length ? denySenders() : emit('setSpamStatus', spam)

// Replying is accepting the thread's senders, with an Undo. The draft lives in this pane, so nothing
// here reloads it away.
const allowOnReply = () => {
  const senders = screenedSenders.value
  if (!senders.length) return
  senders.forEach((sender) => trustHere(sender.email))
  screener.acceptWithUndo(asScreenable(senders), undefined, scopeAccountId.value)
}

// Explicit refresh: ask the parent to reload `get_threads`, then re-derive once the `messages` prop
// updates (tracked by `forceReload`). Background list reloads must NOT re-derive so that unsaved
// inline drafts survive — they only re-derive when the open thread has no data yet.
let forceReload = false
const reload = () => {
  // The thread can be gone by the time this is called: a draft's editor squares up with the list
  // as it unmounts, and what unmounted it was usually the reader leaving. There is no pane left to
  // refresh — the list is the whole of what is being asked for.
  //
  // Still flagged for a re-derive, because the reader can be back inside the thread before the rows
  // arrive: the pane would then have been built from the very copy this reload is replacing, and a
  // background sync leaves drafts alone by design.
  if (!threadID) {
    forceReload = true
    return emit('reloadMails')
  }
  forceReload = true
  void conversation.refetch().catch(() => {})
  emit('reloadMails')
}
// Asked for by a hand other than this pane's (see useThreadReload), and taken once: held while the
// pane was away, it is taken as the pane comes back to the thread.
const { threadReloadRequest, requestThreadReload } = useThreadReload()
watch(
  [threadReloadRequest, () => threadID],
  ([request]) => {
    if (!request || request.threadId !== threadID) return
    threadReloadRequest.value = undefined
    reload()
  },
  { immediate: true },
)
// Fresh rows for the open thread, from the list or from its own fetch: rebuilt from them only on
// first arrival or an explicit refresh. Otherwise synced in place, or a draft being written here
// is torn down and remounted from its last save — every save refetches the thread, and the
// directly-fetched one used to rebuild each time, folding an unfolded quote away mid-sentence and
// throwing the caret back to the start.
const rederive = () => {
  if (forceReload || !thread.value.length) {
    forceReload = false
    loadThread()
    return
  }
  // Otherwise keep unsaved drafts but sync existing mails and pull in any newly-arrived ones.
  syncWithSource()
}
watch(
  () => threadID,
  () => {
    resetCollapsedGroup()
    removedMailIds.clear()
    newToReader.clear()
    thread.value = []
    landsPending = true
    // Going back to the list takes the composer window with it: everything in this pane hangs off
    // `threadID`, the popped-out composer included, so it is unmounted along with the thread it
    // came from. What is left behind is only the memory of it, and the next thread opened mounted
    // a composer on that — the draft from the last conversation, over a thread that had nothing to
    // do with it, in a window that had forgotten it was ever folded away.
    if (!threadID) {
      showSendModal.value = false
      focusedDraft.value = undefined
      poppedOutDraftId.value = undefined
    }
    loadThread()
  },
)
// The list read again (a push, a poll, a write): the conversation is read again with it, and synced
// in place when it lands. After the writes on their way: a row patched as a write left reread the
// conversation before the write reached the server, and its old answer took back the star or pin
// just set, until the next read.
watch(
  () => listed,
  () =>
    threadID &&
    !beside &&
    void writesSettled()
      .then(readAgain)
      .catch(() => {}),
)
watch(foldersIn, (landed) => {
  if (landed && !thread.value.length) loadThread()
})
onMounted(() => loadThread())
const unblockEmailAddress = useMutation(api.mail.screening.remove)
// Said on the click; a refusal takes the toast down (the mutation says why).
function unblockEmailAddressSubmit(email) {
  const input: InputOf<typeof api.mail.screening.remove> = {
    account: scopeAccountId.value,
    emails: [email],
  }
  const shown = raiseToast(__('Sender unblocked'))
  unblockEmailAddress.run(input).then(
    () => screenedAddresses.value.refetch().catch(() => {}),
    () => toast.dismiss(shown),
  )
}

const handleReload = (isUndo = false) => {
  if (thread.value.length == 1) {
    emit('reloadMails')
    if (!isUndo) return goToMailbox()
  }
  reload()
}
// The conversation's account, which in All Inboxes need not be the active one.
const ownEmails = computed(
  () => new Set((identities.value.data ?? []).map((identity) => identity.email.toLowerCase())),
)
const replyToNewest = () => {
  const newest = thread.value.at(-1)
  if (newest) reply(newest)
}
// The phone's reply field names who the reply goes to: the newest message's sender by first name,
// or plain Reply when that is you, as a reply to your own mail goes to whoever it went to.
const replyLabel = computed(() => {
  const last = thread.value.at(-1)
  if (!last || ownEmails.value.has(last.from_email.toLowerCase())) return __('Reply')
  return __('Reply to {0}', [(last.from_name || last.from_email).split(/\s+/)[0]])
})
// Not `reload`, which rebuilds the pane: that folds an older message back up, taking the chip just
// added to it out of sight.
const { reactionsOn, react } = useMessageReactions(
  () => scopeAccountId.value,
  ownEmails,
  refreshInPlace,
)
const replyForwardActions = computed(() =>
  [
    {
      label: __('Reply'),
      tooltip: __('Reply (R)'),
      onClick: () => reply(thread.value.at(-1)),
      icon: Reply,
    },
    {
      label: __('Reply All'),
      tooltip: __('Reply All (Shift+R)'),
      onClick: () => replyAll(thread.value.at(-1)),
      icon: ReplyAll,
      condition: showReplyAll(thread.value.at(-1)),
    },
    {
      label: __('Forward'),
      tooltip: __('Forward (F)'),
      onClick: () => forward(thread.value.at(-1)),
      icon: Forward,
    },
  ].filter((action) => action.condition !== false),
)
const showMailDetails = ref<string>()
const filteredAttachments = (mail: Mail) =>
  mail.attachments.filter(
    (a: Attachment) => a.disposition === 'attachment' || !a.type.startsWith('image/'),
  )

// A bounce (DSN) message renders as a friendly card built from its message/delivery-status
// part instead of the raw MAILER-DAEMON text. The body only comes back as fallback if the
// banner reports there was nothing to render (part unreadable or without recipients).
// The thread's sends that failed, by email id. A bounce never joins the thread it is about, so
// the Outbox, which matches bounces to submissions, is asked about this thread's sends. Drafts
// are skipped: one opened in the thread is local and has no mailboxes yet.
const sentSubmissions = useQuery(api.mail.scheduled.list, () =>
  !readonly &&
  threadID &&
  thread.value.some(
    (m) => !m.draft && m.mailboxes.some((b) => b.mailbox_id === mailboxIds.value.sent),
  )
    ? { account: scopeAccountId.value, thread_id: threadID, undo_status: 'final' }
    : false,
)
const undelivered = computed(
  () =>
    new Map(
      (sentSubmissions.data?.rows || [])
        .map(submissionRow)
        .filter((row) => row.status === 'failed' && row.email_id)
        .map((row) => [row.email_id!, row]),
    ),
)

const dsnCardRendered = ref<Record<string, boolean>>({})
const showsDsnCard = (mail: Mail) => !readonly && !isCollapsed(mail) && !!mail.dsn_blob_id
const dsnReplacesBody = (mail: Mail) =>
  showsDsnCard(mail) && dsnCardRendered.value[mail.name] !== false

// In the dark theme a message's colours are remapped onto the dark canvas, which can spoil a
// design, so each message the remap applies to offers to show it as sent instead, on a light
// canvas. The choice is not kept past a reload. `adaptable` is EmailContent's word on whether
// the remap applies: a message that renders as authored anyway offers nothing.
const bodyViews = ref<Record<string, BodyView>>({})
const onBodyAdaptable = (mail: Mail, adaptable: boolean) => {
  if (!adaptable) delete bodyViews.value[mail.name]
  else bodyViews.value[mail.name] ??= 'adapted'
}
const toggleAsSent = (mail: Mail) => {
  const view = bodyViews.value[mail.name]
  if (view) bodyViews.value[mail.name] = view === 'asSent' ? 'adapted' : 'asSent'
}

// The message's calendar invite, if it carries one — as a text/calendar (or application/ics)
// part or a file merely named *.ics.
const icsAttachment = (mail: Mail) =>
  mail.attachments?.find(
    (a: Attachment) =>
      a.blob_id &&
      (a.type?.toLowerCase().startsWith('text/calendar') ||
        a.type?.toLowerCase() === 'application/ics' ||
        a.filename?.toLowerCase().endsWith('.ics')),
  )
const showAttachmentViewer = ref(false)
const attachments = ref<Attachment[]>([])
const attachmentIndex = ref(0)
const openAttachment = (mailAttachments: Attachment[], idx: number) => {
  attachments.value = mailAttachments
  attachmentIndex.value = idx
  showAttachmentViewer.value = true
}
const zippableAttachments = (mail: Mail) =>
  filteredAttachments(mail).filter((a: Attachment) => a.blob_id)
const downloadingZipMail = ref<string | null>(null)
const downloadAttachmentsAsZip = async (mail: Mail) => {
  const mailAttachments = zippableAttachments(mail)
  if (mailAttachments.length < 2) return
  downloadingZipMail.value = mail.name
  try {
    const url = await getAttachmentsZipUrl(mailAttachments, scopeAccountId.value)
    downloadUrlAsFile(url, `${mail.subject || 'attachments'}.zip`)
  } catch {
    // the resource's onError already raised a toast; just stop spinning
  } finally {
    downloadingZipMail.value = null
  }
}
const lastMessage = computed(() => lastMessageOf(thread.value))
const isCollapsed = (mail: Mail) => isCollapsedIn(mail, lastMessage.value)
const showReplyAll = (mail: Mail) =>
  !mail.draft &&
  mail.groupedRecipients?.to
    ?.concat(mail.groupedRecipients?.cc)
    .filter((m) => !isUserEmail(m.email)).length > 0
const populateDraftMails = (mail: Mail) => {
  // Back from an undone discard: as it was in the editor, which the server may be a save behind.
  const restored = takeRestoredDraft(mail.id)
  if (restored) return (draftMails[mail.name] = { ...restored, name: mail.name })
  draftMails[mail.name] = composeOfDraft(mail)
}

// A reply or forward quotes the whole message: one the view clipped, or holds only the header of, is
// read whole first, and the composer opens with it.
const reply = async (mail: Mail) => {
  allowOnReply()
  await withWholeBody(mail)
  return createLocalDraft(mail, {
    ...getReplyDetails(mail),
    ...getReplyRecipients(mail),
    type: 'reply',
  })
}

const replyAll = async (mail: Mail) => {
  allowOnReply()
  await withWholeBody(mail)
  return createLocalDraft(mail, {
    ...getReplyDetails(mail),
    ...getReplyAllRecipients(mail),
    type: 'replyAll',
  })
}

const forward = async (mail: Mail) =>
  createLocalDraft(await withWholeBody(mail), {
    subject: `Fwd: ${mail.subject || ''}`,
    html_body: getForwardHeader(mail),
    // quoted_content, NOT html_body: content placed in the editor is re-serialized
    // through its schema, which strips the original mail's tables/styles/attributes.
    // Like a reply's quote, the forwarded original stays out of the editor and is
    // concatenated back verbatim at send time.
    quoted_content: getForwardedBody(mail),
    attachments: mail.attachments || [],
    forwarded_from_id: mail.id,
    type: 'forward',
  })
const createLocalDraft = (mail: Mail, draftDetails: ComposeMailData) => {
  mail.collapsed = false
  const name = `draft:${mail.name}`
  if (name in draftMails) discardLocalDraft(name)
  nextTick(() => {
    draftMails[name] = {
      name,
      ...draftDetails,
    }
    // The thread entry only hosts the inline desktop editor. A phone writes it in the quick reply
    // over the thread's foot instead, which can hand it on to the compose page.
    if (isMobile.value) return openQuickReply(name)
    const index = thread.value.indexOf(mail)
    const draft = thread.value.find((m: Mail) => m.name === name)
    if (index !== -1 && !draft)
      thread.value.splice(index + 1, 0, {
        ...draftMails[name],
        draft: 1,
        show: true,
      })
    setTimeout(() =>
      threadContainerRef.value?.querySelector(`[data-mail-name="${name}"]`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      }),
    )
  })
}
// A reply's card out of the thread, and its composer with it.
const dropDraftCard = (name: string) => {
  delete draftMails[name]
  thread.value = thread.value.filter((mail: Mail) => mail.name !== name)
}
// A saved reply discarded from its card on a phone: off the thread and the lists at once, and
// deleted once the toast's Undo has passed. Undo lets it back, where it was (see heldDrafts).
const { requestListReload, requestRowReload } = useListReload()
const { setUndoAction, retireUndoAction } = useUndo()
const discardSavedDraft = (mail: Mail) => {
  holdDraft(mail.id)
  discardLocalDraft(mail.name)
  commitAfterUndo({
    message: __('Draft discarded'),
    removal: { kind: 'draft', account: scopeAccountId.value, id: mail.id },
    onSent: requestListReload,
    restore: () => releaseDraft(mail.id),
    undoSlot: { set: (action) => setUndoAction(action), retire: retireUndoAction },
  })
}
// Who a saved draft goes out as, on its card: a name, as a sent message's card gives it. A reply
// saved from the quick reply carries none of its own, so it is the identity's; which address it goes
// from is the compose page's to show.
const draftSender = (mail: Mail) =>
  mail.from_name || identityOf(mail.from_email)?._name || mail.from_email
// The sending identity's signature, which a draft's card leaves out of what was written.
const signatureOf = (email?: string) => identityOf(email)?.html_signature ?? undefined
const discardLocalDraft = (mail: string) => {
  dropDraftCard(mail)
  // Opened from Drafts, the thread was there for its draft: with the last one gone it has left the
  // folder, and the list has already let it go, so the pane goes with it. Undo puts it back in the list.
  if (mailbox === mailboxIds.value.drafts && !thread.value.some((m: Mail) => m.draft)) goToMailbox()
}

// Shortcuts

const handleKeydown = (e: KeyboardEvent) => {
  // Read-only views (the Screener) expose no reply/forward, so their shortcuts are inert too.
  // The listener sits on window, so it only acts while a Mail route is active.
  if (readonly || beside || !isMailRoute(route)) return
  // Chrome fires a keydown with no key when it autofills a field.
  if (!e.key) return
  const key = e.key.toLowerCase()
  // ⌘P / Ctrl+P prints the conversation rather than the app around it — from a field too, which
  // shouldIgnoreKeypress would rule out. Over a dialog or the attachment viewer it is the browser's.
  if (key === 'p' && (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey) {
    if (isOverlayPresent() || !printableMails.value.length) return
    e.preventDefault()
    printThread()
    return
  }
  if (shouldIgnoreKeypress(e)) return
  const lastMail = thread.value?.at(-1)
  if (!lastMail || lastMail.draft) return

  // Reply/Reply All shortcut
  if (key === 'r') {
    e.preventDefault()
    if (e.shiftKey) replyAll(lastMail)
    else reply(lastMail)
    return
  }

  // Forward shortcut
  if (key === 'f') {
    e.preventDefault()
    forward(lastMail)
  }
}
onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))
// `folder`: the one the pin is made in or taken from (see suite/mail/pins.py).
const onSetPinned = (pinned: boolean, folder: string) => {
  const ids = (thread.value ?? []).filter((mail) => mail.id).flatMap(mailCopyIds)
  thread.value?.forEach((mail: Mail) => {
    const others = (mail.pinned_in ?? []).filter((id) => id !== folder)
    mail.pinned_in = pinned ? [...others, folder] : others
  })
  emit('setPinned', ids, pinned, folder)
}
const syncFlagged = (ids: string[], flagged: boolean) =>
  thread.value?.forEach((mail: Mail) => {
    if (ids.includes(mail.id)) mail.flagged = flagged ? 1 : 0
  })
// Filing the thread in a folder or taking it out, from the toolbar's Folders menu: the thread's
// mail shows it at once, so the menu's tick follows the click rather than the list's next refresh,
// and the request goes up behind it. A refused one is corrected by that refresh. The list is told
// first: it notes the folders as they were, for Undo, and the pane shares those folders with it —
// changed first, the note already held the new one, and Undo left the thread in it.
const fileThread = (mailboxId: string, add: boolean) => {
  emit(add ? 'addThreadToMailbox' : 'removeThreadFromMailbox', mailboxId)
  syncMailboxMembership(mailboxId, add)
}
const syncMailboxMembership = (mailboxId: string, add: boolean) => {
  if (add) {
    const mb = scope.mailboxes.value.data?.find((m: MailboxData) => m.id === mailboxId)
    if (!mb) return
    const entry: Mailbox = {
      mailbox: mb.name,
      mailbox_id: mb.id,
      mailbox_name: mb._name,
    }
    thread.value?.forEach((mail: Mail) => {
      if (!mail.mailboxes.some((m) => m.mailbox_id === mailboxId)) mail.mailboxes.push(entry)
    })
  } else
    // Out of the folder wherever that leaves the message somewhere — the server keeps a message's
    // last folder too (see folderTicks).
    thread.value?.forEach((mail: Mail) => {
      if (mail.mailboxes.length > 1)
        mail.mailboxes = mail.mailboxes.filter((m) => m.mailbox_id !== mailboxId)
    })
}

// Optimistically drop a message from the pane (per-message trash/junk/delete) before its request
// fires. Returns whether that emptied the visible thread (so the caller can close the pane + drop the
// row from the list) and a rollback that restores the message in place. Action-agnostic.
const removeMailFromView = (mailId: string) => {
  const idx = thread.value.findIndex((m: Mail) => m.id === mailId)
  if (idx === -1)
    return {
      emptied: false,
      rollback: () => {},
    }
  const [removed] = thread.value.splice(idx, 1)
  removedMailIds.add(mailId)
  return {
    emptied: thread.value.length === 0,
    rollback: () => {
      removedMailIds.delete(mailId)
      // Only re-insert into the pane if it's STILL showing this mail's thread. If the removal
      // emptied the thread, the pane navigated to a different thread by now — splicing the mail in
      // there would append it to an unrelated conversation. The undo restores the thread to the
      // list instead; re-opening it reloads its messages fresh.
      if (removed.thread_id === threadID) thread.value.splice(idx, 0, removed)
    },
  }
}
// Takes a message out of the pane ahead of the server — a block sends it to Junk — and leaves the
// thread if it was the last one. Returns what puts it back.
const dropMail = (mailId: string) => {
  const { emptied, rollback } = removeMailFromView(mailId)
  if (emptied) goToMailbox()
  return rollback
}
// The open conversation's messages, every copy of each beside it: what an action on the
// conversation reaches when the list holds no row for it, as when it was opened from a link (B25).
const conversationMessages = (id: string): Mail[] =>
  id === threadID ? (sourceMessages() ?? []) : []
defineExpose({
  syncFlagged,
  syncMailboxMembership,
  removeMailFromView,
  conversationMessages,
})
const focusedDraft = ref<string>()
const showSendModal = ref(false)
const composeWindow = useTemplateRef('composeWindow')

// The id of the draft that went to the window, kept here rather than asked of the window itself.
//
// It has to be a ref, and the reason is the whole of this: a draft popped out is written to on the
// way — the reply learns its own id on the first save — and the thread has to notice. The window
// knows, but it knows in a plain variable inside `useComposeWindow`, which no render is watching;
// a card checking it as it drew got the answer from before the window opened and never asked
// again, so the editor stayed in the thread underneath the very window that had taken it.
const poppedOutDraftId = ref<string>()
watch(
  () => composeWindow.value?.mail?.id,
  (id) => id && (poppedOutDraftId.value = id),
)

// The one draft the composer window is holding, whichever row it has become.
//
// Either name answers, because the row is one thing and then the other. A reply started in the pane
// is a local `draft:<source>` entry with no id at all — a save from in here does not reload the
// thread, so the row keeps that name and never learns one. Popped out, the same save does reload:
// the local row goes, and the server's draft takes its place under a name and an id of its own.
// Matching on the id alone missed the first, and on the name alone missed the second — either way
// the editor sat in the thread underneath the window that had taken it.
//
// Asked of a row rather than assumed of every draft, because "a draft is in the window" is not the
// same question. This pane is reused as the reader moves between threads, so a draft popped out of
// one conversation is still in the window while another is on screen — and that one's own draft is
// not the one being written elsewhere.
const isDraftInWindow = (mail: Mail) => {
  if (!mail.draft) return false
  if (mail.name === focusedDraft.value) return true
  return !!poppedOutDraftId.value && mail.id === poppedOutDraftId.value
}

// A draft being written in the composer window rather than in the thread. The thread stands the
// notice in its place, or the same reply sits in two editors that do not share their state.
//
// Keyed on the window still being open rather than on clearing `focusedDraft`: the card returns the
// moment it closes, and discarding — which reads `focusedDraft` as it fires — still knows which
// draft it meant.
const isPoppedOut = (mail: Mail) =>
  showSendModal.value && !!focusedDraft.value && isDraftInWindow(mail)

// Bring the reply back into the conversation, carrying whatever it has become.
//
// Closing the window is not by itself enough. The window's composer built a draft of its own out of
// the details it was handed, so nothing typed into it has ever reached `draftMails` — the card came
// back reading as it did at the moment of pop-out, and its own autosave then wrote that stale text
// over the server's copy. So the live draft is taken from the composer while it is still there.
// Reading it back from the server instead would mean waiting on the two-second autosave, and a
// reader who clicks this a second after typing is exactly the case that goes wrong.
//
// Copied rather than adopted, and layered over the entry already there: the composer models the
// message and not the thread's bookkeeping, so the reply type — which is what draws the card's
// icon and decides whether From and Subject are shown — survives from underneath.
const showDraftInThread = () => {
  const live = composeWindow.value?.mail
  const name = focusedDraft.value
  if (live && name)
    draftMails[name] = {
      ...draftMails[name],
      ...JSON.parse(JSON.stringify(live)),
    }
  showSendModal.value = false
}

// Discard, heard as it starts rather than once the delete lands. The card is withheld only while
// the window is open, and `discardMail` closes before it deletes — so without this the thread took
// the draft back and showed it for the length of the request, on its way to being destroyed.
//
// Only the row being discarded: a thread can hold a second draft — a server one and a reply just
// started in the pane — and that one is not going anywhere. The row is going anyway; a delete that
// fails is put back by the reload behind it.
const dropPoppedOutDraft = () => {
  if (!focusedDraft.value) return
  delete draftMails[focusedDraft.value]
  thread.value = thread.value.filter((m: Mail) => !isDraftInWindow(m))
}
const popOutDraft = (mail: ComposeMailData, startAt?: PendingCompose['startAt']) => {
  if (!mail.name) return
  draftMails[mail.name] = mail

  // Mobile composes on a page of its own rather than in an overlay — see ComposeView. Nothing has
  // to be handed back on the way out: leaving the compose route remounts this thread, so the reply
  // that was just sent is there in the refetch, and a local draft that was discarded is gone with
  // the component that was holding it.
  if (isMobile.value) {
    openComposePage(router, scopeAccountId.value, mail, startAt)
    return
  }

  // Taken here as well as from the window, so the card goes the moment the window opens rather than
  // a frame later, once the composer inside it has mounted and can be asked.
  poppedOutDraftId.value = mail.id
  focusedDraft.value = mail.name
  showSendModal.value = true
}
// Toasts rise above the reply island, as they do above the list's bars (see phoneBarsAway).
const replyIsland = useTemplateRef<HTMLElement>('replyIsland')
liftToastsOver(replyIsland)
// The reply a phone is writing in the thread's quick reply, by its draft name. One at a time: a reply
// started from another message takes its place, and the one it replaces keeps as a draft.
const quickDraft = ref<string>()
const quickKey = ref(0)
// How much of the screen's foot the quick reply covers, so the thread scrolls clear of it.
const quickCover = ref(0)
const openQuickReply = (name: string) => {
  quickKey.value++
  quickDraft.value = name
}
const closeQuickReply = () => {
  if (quickDraft.value) delete draftMails[quickDraft.value]
  quickDraft.value = undefined
}
const expandQuickReply = (mail: ComposeMailData, startAt?: PendingCompose['startAt']) => {
  const name = quickDraft.value
  closeQuickReply()
  popOutDraft({ ...mail, name: mail.name ?? name }, startAt)
}
// A reply in the quick reply saves on its way out, by when the reader may have gone back to the list
// or on to another thread. The thread it was written in then reloads when it is open again (see
// useThreadReload), or it comes back from the list without the draft; and its row reads again, or
// it goes on counting the conversation without the reply until the list is next read.
let paneGone = false
onUnmounted(() => (paneGone = true))
const reloadAfterQuickReply = (writtenIn: string) => () => {
  if (!paneGone && writtenIn === threadID) return reload()
  requestThreadReload(writtenIn)
  requestRowReload(writtenIn)
}
// It belongs to the thread it was started in; moving to another keeps it as a draft (see QuickReply).
watch(
  () => threadID,
  () => closeQuickReply(),
)

const getSourceMail = (mail: string) =>
  thread.value.find((m: Mail) => m.name === mail.split(':')[1])
const getReplyDetails = (mail: Mail) => ({
  from_email: getReplyIdentityEmail(mail),
  subject: mail.subject?.startsWith('Re: ') ? mail.subject : `Re: ${mail.subject}`,
  quoted_content: getQuotedContent(mail),
  attachments: mail.attachments?.filter((a: Attachment) => a.disposition === 'inline') || [],
  in_reply_to: mail.message_id,
  in_reply_to_id: mail.id,
})
const getReplyRecipients = (mail: Mail) => ({
  to: isUserEmail(mail.from_email)
    ? mail.groupedRecipients?.to
    : mail.reply_to.length
      ? mail.reply_to
      : [
          {
            email: mail.from_email,
            display_name: mail.from_name || undefined,
          },
        ],
})
const getReplyAllRecipients = (mail: Mail) => {
  if (isUserEmail(mail.from_email))
    return {
      to: mail.groupedRecipients?.to,
      cc: mail.groupedRecipients?.cc,
    }
  else
    return {
      to: mail.reply_to.length
        ? mail.reply_to
        : [
            {
              email: mail.from_email,
              display_name: mail.from_name || undefined,
            },
          ],
      cc: [...(mail.groupedRecipients?.to ?? []), ...(mail.groupedRecipients?.cc ?? [])].filter(
        (r) => !isUserEmail(r.email),
      ),
    }
}

// Addresses arrive in whatever casing the other side used: match case-insensitively.
const identityOf = (email?: string) =>
  identities.value.data?.find((i: Identity) => i.email.toLowerCase() === email?.toLowerCase())
// The identity's own spelling, since the composer looks the address up by that.
const getIdentityEmail = (email?: string) => identityOf(email)?.email
const isUserEmail = (email: string) => !!getIdentityEmail(email)

// The identity a reply should go out as: the one the message was addressed to (the sender,
// when the message is our own). Undefined when no identity took part, and the composer falls
// back to the account's default outgoing address, then its first identity.
const getReplyIdentityEmail = (mail: Mail) => {
  const { to = [], cc = [], bcc = [] } = mail.groupedRecipients ?? {}
  return getIdentityEmail(
    [mail.from_email, ...[...to, ...cc, ...bcc].map((r) => r.email)].find(isUserEmail),
  )
}

// A date in a mail's own words opens Calendar's new-event form over the mail, at that date and
// filled in from the mail, for the reader to finish and save without leaving it. Not in a draft,
// which is still the reader's to write, nor in a thread shown for reading alone.
const offersEvents = (mail: Mail) => !readonly && !mail.draft
const openNewEvent = useNewEventDialog()
const createEventAt = (mail: Mail, date: NamedDate) => void openNewEvent(eventFromMail(mail, date))

// The plain-text reading of a body, normalised. Servers hand some bodies over already
// entity-escaped, and those carry no real tags — so they take this path, where showing
// them verbatim (or escaping them again) puts `&lt;` in front of the reader instead of
// the address it stands for. Both consumers below start from here.
const getPlainTextBody = (mail: Mail) => decodeHtmlEntities(mail.html_body || mail.text_body || '')

// A body with no markup is plain text, so it has to be escaped before going in here: the
// reader parses this as HTML. Bounce notices are the case that bites, since their
// `RCPT TO:<user@host>` reads as an unknown tag, which the sanitizer then drops, silently
// deleting the very addresses the notice is about.
// Deliberately not a <pre>: the editor parses one as a code block, so quoting or forwarding
// a plain-text mail used to hand the recipient the sender's prose in monospace that never
// wrapped. plainTextToHtml keeps the line breaks without asking for that.
const bodyHtml = (mail: Mail) => {
  if (hasHtmlContent(mail.html_body)) return mail.html_body
  const text = getPlainTextBody(mail)
  return `<div style="white-space: pre-wrap">${text ? plainTextToHtml(text) : '&nbsp;'}</div>`
}
// Contained, not verbatim: the original's body/html style rules would otherwise
// repaint the entire outgoing mail (e.g. a marketing mail's dark backdrop
// bleeding over the sender's own text).
const getBodyContent = (mail: Mail) => containEmailHtml(bodyHtml(mail))
// ── Printing ────────────────────────────────────────────────────────────────────────────────────

// A message as it goes on paper: its own body, with remote content held back where the reader holds
// it back — printing is no reason to load what the reader chose not to.
const printed = (mail: Mail): PrintedMessage => {
  // Bcc is only ever on the sender's own copy, which is theirs to print.
  const { to, cc, bcc } = getGroupedRecipients(mail.recipients ?? [], true, true)
  return {
    from: mail.from_name ? `${mail.from_name} <${mail.from_email}>` : mail.from_email,
    to,
    cc,
    bcc,
    receivedAt: mail.received_at,
    body: bodyHtml(mail),
    blockRemote: isBlocked(mail),
    attachments: filteredAttachments(mail).map((attachment) => attachment.filename),
  }
}
const printMail = async (mail: Mail) =>
  printMessages(mail.subject, [printed(await withWholeBody(mail))])
// The whole conversation, drafts aside, as it reads from the top.
const printableMails = computed(() => thread.value.filter((mail) => !mail.draft))
// Print all opens the conversation's print page in a window of its own, which reads every message
// whole, asks which to print past PRINT_LIMIT, and prints itself (decision D3).
const printThread = () => {
  if (!threadID || !printableMails.value.length) return
  const page = router.resolve({
    name: 'mail-print',
    params: { accountId: scopeAccountId.value, threadID },
    query: { view: mailbox },
  })
  window.open(page.href, '_blank', 'noopener')
}

const getQuotedContent = (mail: Mail) => `
		<div class="frappe_mail_quote">
			On ${dayjs(mail.received_at).format('DD MMM YYYY [at] h:mm A')}, ${mail.from_email} wrote:
			<blockquote style="margin-left: 8px">
				${getBodyContent(mail)}
			</blockquote>
		</div>
	`

// The header is our own plain text, which the editor round-trips unharmed — so it
// lives in html_body, visible and editable in the composer, with the signature
// inserted above it (see useComposeMail's prefilledBody). Only the original's
// body needs to stay out of the editor (see getForwardedBody).
const getForwardHeader = (mail: Mail) => {
  const recipients = getGroupedRecipients(mail.recipients, true, true)
  return `
		<div>
			<br><br>
			---------- Forwarded message ---------<br>
			From: ${mail.from_name} &lt;${mail.from_email}&gt;<br>
			Date: ${dayjs(mail.received_at).format('ddd, MMM D, YYYY [at] h:mm A')}<br>
			Subject: ${mail.subject || ''}<br>
			To: ${recipients.to}<br>
			${recipients.cc ? `Cc: ${recipients.cc}<br>` : ''}
		</div>
	`
}
const getForwardedBody = (mail: Mail) =>
  `<div class="frappe_mail_fwd"><br><br>${getBodyContent(mail)}</div>`
</script>
