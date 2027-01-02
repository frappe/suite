<template>
  <div
    v-if="threadID"
    class="flex h-full flex-col overflow-hidden"
    :class="beside ? 'pointer-events-none absolute inset-0' : 'relative'"
    :inert="!!beside"
    :aria-hidden="beside ? 'true' : undefined"
  >
    <div v-if="!readonly" class="contents" :class="{ invisible: beside }">
      <ThreadHeader
        :locked="!!acting"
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
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <div :key="isMobile ? threadID : 'thread'" class="flex h-full flex-col" :style="trackStyle">
        <div ref="threadContainer" class="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <LoadError
            v-if="loadFailed"
            :title="__('Couldn’t open this conversation')"
            :error="conversation.error"
            :retrying="conversation.isFetching"
            @retry="retryThread"
          >
            <Button variant="ghost" :label="__('Back')" @click="goToMailbox" />
          </LoadError>
          <MailThreadSkeleton v-else-if="!thread.length" />
          <div
            v-else
            class="space-y-2 sm:px-5 sm:pt-5"
            :class="{
              'pb-[calc(4.5rem+env(safe-area-inset-bottom))]': isMobile && !thread?.at(-1)?.draft,
              'pb-[calc(1.5rem+env(safe-area-inset-bottom))]': isMobile && thread?.at(-1)?.draft,
              'sm:pb-24': isComposeWindowOpen(),
              'sm:pb-6': !isComposeWindowOpen(),
              'sm:flex sm:h-full sm:flex-col': isDraftAlone,
            }"
            :style="quickDraft ? { paddingBottom: `${quickCover + 12}px` } : undefined"
          >
            <div
              v-if="thread?.length && !isDraftAlone"
              class="max-sm:px-4 max-sm:pb-2 max-sm:pt-1"
              :class="hasStrip ? 'sm:pb-1' : 'sm:pb-2'"
            >
              <h1
                class="text-ink-gray-8 text-xl-semibold group/subject flex items-start gap-1 !leading-7"
              >
                <span
                  v-if="threadSubject"
                  ref="subjectText"
                  class="min-w-0 flex-1 break-words max-sm:select-none max-sm:[-webkit-touch-callout:none]"
                >
                  {{ threadSubject }}
                  <Button
                    v-if="!isMobile"
                    variant="ghost"
                    class="ml-1 align-top opacity-0 focus-visible:opacity-100 group-hover/subject:opacity-100 [@media(hover:none)]:opacity-100"
                    :tooltip="__('Copy subject')"
                    :aria-label="__('Copy subject')"
                    @click="copyToClipBoard(threadSubject)"
                  >
                    <template #icon>
                      <span class="lucide-copy icon" aria-hidden="true" />
                    </template>
                  </Button>
                </span>
                <span v-else class="text-ink-gray-4 min-w-0 flex-1">{{ __('[No subject]') }}</span>
              </h1>
              <p v-if="accountAddress" class="text-ink-gray-5 text-p-sm mt-0.5 break-words">
                {{ accountAddress }}
              </p>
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
            <div v-if="hasStrip" class="space-y-2 max-sm:px-3 sm:mb-4">
              <ThreadStrip v-if="returned" :icon="noReply ? 'lucide-bell' : 'lucide-clock'">
                <span class="flex flex-wrap gap-x-2">
                  <span>{{ returnedText.text }}</span>
                  <span v-if="returnedText.detail" class="text-ink-gray-5">
                    {{ returnedText.detail }}
                  </span>
                </span>
                <template #actions>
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
            <template v-for="group in mailsByDay" :key="group.date">
              <div
                v-if="daysHeaded"
                class="text-ink-gray-5 text-xs-medium max-sm:px-4"
                :class="{ 'pt-4': group !== mailsByDay[0] }"
              >
                {{ getFormattedDate(group.date) }}
              </div>
              <template v-for="mail in group.mails" :key="mail.name">
                <ThreadDivider
                  v-if="shouldShowUnseenMarker(mail.id)"
                  class="!text-ink-blue-6 max-sm:px-3 [&_.border-t]:border-[var(--outline-blue-3)]"
                  :message="unseenMessage"
                />

                <button
                  v-if="mail.name === firstMailOfCollapsedGroup"
                  class="text-ink-gray-5 hover:text-ink-gray-8 active:text-ink-gray-8 flex w-full cursor-pointer items-center transition-colors max-sm:px-3 max-sm:py-1.5"
                  data-fold
                  :aria-busy="unfolding"
                  @click="expandFold"
                >
                  <span class="flex-1 border-t" />
                  <span class="flex items-center gap-1.5 px-2 py-1 text-xs">
                    <LoadingIndicator v-if="unfolding" class="size-3.5" />
                    <span v-else class="lucide-chevrons-up-down size-3.5" aria-hidden="true" />
                    {{ foldLabel }}
                  </span>
                  <span class="flex-1 border-t" />
                </button>
                <div
                  v-if="!collapsedMailNames.has(mail.name) && !isPoppedOut(mail)"
                  :data-mail-name="mail.name"
                  class="group/card"
                  :class="{
                    'bg-surface-base mx-3 rounded-6 border px-3':
                      isMobile && (thread.length > 1 || mail.draft),
                    'px-4 pt-1': isMobile && thread.length === 1 && !mail.draft,
                    'pb-3.5 pt-2.5':
                      isMobile && (thread.length > 1 || mail.draft) && !isCollapsed(mail),
                    'pb-4': isMobile && thread.length === 1 && !mail.draft,
                    'py-2.5': isMobile && isCollapsed(mail),
                    'bg-surface-gray-2': pressedDraft === mail.name,
                    'sm:rounded-6': thread.length > 1 || mail.draft,
                    'sm:px-4 sm:py-3': thread.length > 1 && !mail.draft && !isCollapsed(mail),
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
                  <div
                    v-if="mail.draft && !draftMails[mail.name]"
                    class="text-ink-gray-5 flex items-center gap-2 p-4 text-sm"
                    :role="unreadable.has(mail.id) ? 'alert' : 'status'"
                  >
                    <template v-if="unreadable.has(mail.id)">
                      {{ __('This draft couldn’t be loaded.') }}
                      <Button variant="ghost" size="sm" @click="readBodies([mail.id])">
                        {{ __('Try again') }}
                      </Button>
                    </template>
                    <template v-else>
                      <span class="lucide-loader-circle size-3.5 animate-spin" aria-hidden="true" />
                      {{ __('Loading draft') }}
                    </template>
                  </div>
                  <LazyComposeMailEditor
                    v-else-if="mail.draft && !isMobile"
                    v-model="mail.show"
                    :reload-mails="reload"
                    :mail-details="draftMails[mail.name]"
                    :show-sent="() => showSent(mail.name)"
                    :is-in-thread="true"
                    :fills-host="isDraftAlone"
                    @discard-mail="discardLocalDraft(mail.name)"
                    @reply="withSourceMail(mail.name, reply)"
                    @reply-all="withSourceMail(mail.name, replyAll)"
                    @forward="withSourceMail(mail.name, forward)"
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
                          isMobile && 'mt-1 size-9',
                          !isCollapsed(mail) && !isMobile && 'cursor-pointer',
                        ]"
                        @pointerdown="noteSenderCardPress(mail)"
                        @click="toggleSenderCard(mail, $event)"
                      />
                      <div
                        class="flex min-w-0 flex-1 justify-between text-sm"
                        :class="{ 'items-center': isCollapsed(mail) && !isMobile }"
                      >
                        <div
                          class="flex truncate"
                          :class="
                            isCollapsed(mail) && !isMobile
                              ? 'mr-3 h-5 flex-1 items-baseline space-x-3'
                              : isCollapsed(mail)
                                ? 'flex-1 flex-col'
                                : 'mr-3 flex-col'
                          "
                        >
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
                                <div
                                  class="flex min-w-0 max-w-full items-center space-x-1.5"
                                  :class="{ 'cursor-pointer': !isCollapsed(mail) && !isMobile }"
                                  @pointerdown="noteSenderCardPress(mail)"
                                  @click="toggleSenderCard(mail, $event)"
                                >
                                  <span
                                    class="text-md-semibold max-w-full shrink-0 truncate"
                                    :class="{ 'leading-5': !isMobile }"
                                  >
                                    {{ mail.from_name || mail.from_email }}
                                  </span>
                                  <span
                                    v-if="!isMobile && !isCollapsed(mail)"
                                    class="text-ink-gray-5 flex min-w-0 leading-4"
                                  >
                                    <span class="truncate">{{ mail.from_email }}</span>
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
                          <WrappingAddress
                            v-if="
                              isMobile && !isCollapsed(mail) && mail.from_name && showsAddress(mail)
                            "
                            class="text-ink-gray-7 leading-5"
                            :email="mail.from_email"
                          />
                          <div
                            v-if="!isCollapsed(mail) && recipientsSummary(mail)"
                            class="flex items-center space-x-1.5 truncate"
                            :class="isMobile ? 'h-5 leading-5' : 'mt-0.5 h-4 leading-4'"
                          >
                            <span class="truncate">
                              {{ recipientsSummary(mail) }}
                            </span>
                            <template v-if="!mail.draft">
                              <span
                                v-if="isMobile"
                                class="lucide-chevron-down text-ink-gray-6 mt-px h-3.5 w-3.5 shrink-0 rounded-1 transition-transform duration-200"
                                :class="{
                                  'rotate-180': showMailDetails === mail.name,
                                }"
                                aria-hidden="true"
                                @click.stop="
                                  showMailDetails =
                                    showMailDetails === mail.name ? undefined : mail.name
                                "
                              />
                              <MailDetailsPopover v-else :mail />
                            </template>
                          </div>
                          <div v-if="!isCollapsed(mail)" class="mt-1 flex h-5 items-center gap-2">
                            <DraftBadge v-if="mail.draft" />
                            <MailDate :datetime="mail.received_at" />
                          </div>
                          <span
                            v-if="isCollapsed(mail) && isMobile"
                            class="text-ink-gray-5 h-5 truncate text-base leading-5"
                          >
                            {{ mail.preview }}
                          </span>
                          <span
                            v-if="isCollapsed(mail) && !isMobile"
                            class="text-ink-gray-5 min-w-0 flex-1 truncate leading-5"
                          >
                            {{ mail.preview }}
                          </span>
                        </div>
                        <div
                          v-if="!(isMobile && isCollapsed(mail))"
                          class="flex items-center space-x-1"
                          :class="{
                            'h-6 self-start': !isCollapsed(mail) || isMobile,
                          }"
                        >
                          <div
                            class="relative flex items-center"
                            :class="{
                              'sm:min-w-15 sm:justify-end': isCollapsed(mail) && !isMobile,
                            }"
                          >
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
                            <div
                              v-if="!isMobile && !readonly"
                              :class="
                                isCollapsed(mail)
                                  ? 'absolute right-0 top-1/2 hidden h-5 -translate-y-1/2 items-center gap-1 sm:group-hover/card:flex sm:group-has-[[data-state=open]]/card:flex'
                                  : 'isolate flex gap-1 sm:-mr-1.5'
                              "
                            >
                              <LockedActions :locked="!!acting">
                                <MailActions
                                  :mailbox
                                  :mail
                                  :is-collapsed="false"
                                  :show-reply-all="showReplyAll(mail)"
                                  :pop-out-draft
                                  :reply
                                  :reply-all
                                  :forward
                                  :thread="thread"
                                  :hide-star="isCollapsed(mail)"
                                  :body-view="bodyViews[mail.name]"
                                  @set-flagged="onSetFlagged"
                                  @toggle-as-sent="toggleAsSent(mail)"
                                  @trust-domain="allowDomain"
                                  @block-sender="blockSender(mail)"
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
                              </LockedActions>
                            </div>
                          </div>
                          <div
                            v-if="isMobile && !isCollapsed(mail) && !readonly"
                            class="isolate -mr-2 flex items-center gap-1"
                          >
                            <LockedActions :locked="!!acting">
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
                                :thread="thread"
                                :body-view="bodyViews[mail.name]"
                                @set-flagged="onSetFlagged"
                                @toggle-as-sent="toggleAsSent(mail)"
                                @trust-domain="allowDomain"
                                @block-sender="blockSender(mail)"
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
                            </LockedActions>
                          </div>
                          <div
                            v-if="isCollapsed(mail) && !readonly && !mail.draft && !isMobile"
                            class="!-mr-1.5 flex h-5 items-center"
                          >
                            <LockedActions :locked="!!acting">
                              <Button
                                variant="ghost"
                                :tooltip="mail.flagged ? __('Unstar') : __('Star')"
                                :aria-label="mail.flagged ? __('Unstar') : __('Star')"
                                @click.stop="onSetFlagged(mailCopyIds(mail), !mail.flagged)"
                              >
                                <template #icon>
                                  <StarredIcon v-if="mail.flagged" class="icon" />
                                  <span v-else class="lucide-star icon" aria-hidden="true" />
                                </template>
                              </Button>
                            </LockedActions>
                          </div>
                        </div>
                      </div>
                    </div>

                    <MailDetails
                      v-if="!isCollapsed(mail) && showMailDetails === mail.name"
                      :mail
                      class="mb-4"
                    />

                    <ScreenerThreadBanner
                      v-if="mail.name === screenerMail"
                      :class="isCollapsed(mail) ? 'mt-3' : 'mb-4'"
                      :senders="screenedSenders"
                      :first-time="isFirstTime(mail)"
                      @allow="allowSenders()"
                      @allow-one="(email: string) => allowSenders([email])"
                      @deny="denySenders()"
                    />
                    <div v-if="openedNames.has(mail.name)" v-show="!isCollapsed(mail)">
                      <div
                        v-if="!readonly && isSenderBlocked(mail.from_email)"
                        class="bg-surface-gray-1 mb-4 flex items-center gap-3 rounded-6 px-3 py-2"
                        role="region"
                        :aria-label="__('Blocked sender')"
                      >
                        <span
                          class="lucide-ban text-ink-gray-5 size-4 shrink-0"
                          aria-hidden="true"
                        />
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
                      <HiddenImagesBanner
                        v-if="hiddenImagesByMail.has(mail.name)"
                        class="mb-3"
                        :images="hiddenImagesByMail.get(mail.name)!"
                        @show="showImagesOf(mail)"
                      />
                      <CalendarInviteBanner
                        v-if="!readonly && !isCollapsed(mail) && icsAttachment(mail)"
                        :key="`invite-${mail.name}`"
                        :attachment="icsAttachment(mail)!"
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
                        <span
                          class="lucide-loader-circle size-3.5 animate-spin"
                          aria-hidden="true"
                        />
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
                          :ask-before-links="asksBeforeLinks(mail)"
                          @open-link="openLink(mail, $event)"
                          @pick-date="createEventAt(mail, $event)"
                          @adaptable="(adaptable: boolean) => onBodyAdaptable(mail, adaptable)"
                        />

                        <PlainTextBody
                          v-else
                          :text="getPlainTextBody(mail)"
                          :term="isMatch(mail) ? searchTerm : ''"
                          :sent-at="offersEvents(mail) ? mail.received_at : undefined"
                          :ask-before-links="asksBeforeLinks(mail)"
                          class="font-sans !font-normal text-base !leading-5 sm:text-sm"
                          @open-link="openLink(mail, $event)"
                          @pick-date="createEventAt(mail, $event)"
                        />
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
                            <span
                              v-if="downloadingZipMail === mail.name"
                              class="lucide-loader-circle h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                            <span v-else class="lucide-download h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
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

                      <LockedActions v-if="!mail.draft" :locked="!!acting">
                        <MessageReactions
                          :reactions="reactionsOn(mail)"
                          :own-emails="ownEmails"
                          :readonly="readonly"
                          :refusal="mail.cannot_react"
                          class="mt-4"
                          :class="{ 'sm:mb-5': thread.length === 1 }"
                          @react="(emoji: string) => react(mail, emoji)"
                        />
                      </LockedActions>
                    </div>
                  </template>
                </div>

                <div
                  v-else-if="!collapsedMailNames.has(mail.name)"
                  class="text-ink-gray-8 rounded-6 border px-5 py-3 text-sm"
                >
                  {{ __('This draft is open in another window.') }}
                  <button
                    class="text-ink-blue-6 cursor-pointer font-medium hover:underline"
                    @click="showSendModal = false"
                  >
                    {{ __('Edit here instead') }}
                  </button>
                </div>
              </template>
            </template>

            <div
              v-if="!readonly && thread.length && !thread?.at(-1)?.draft && isMobile"
              v-show="!quickDraft"
              ref="replyIsland"
              class="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
            >
              <div
                class="bg-surface-elevation-2 pointer-events-auto flex h-12 items-center gap-1 rounded-full border p-1 shadow-xl"
              >
                <LockedActions :locked="!!acting">
                  <Button
                    variant="ghost"
                    size="lg"
                    class="text-ink-gray-5 !text-md-medium min-w-0 flex-1 !justify-start !rounded-full"
                    :label="replyLabel"
                    @click="replyToNewest"
                  >
                    <template #prefix>
                      <span class="lucide-reply size-5 shrink-0" aria-hidden="true" />
                    </template>
                  </Button>
                  <Button
                    v-for="action in replyForwardActions.filter(
                      (action) => action.icon !== 'lucide-reply',
                    )"
                    :key="action.label"
                    variant="ghost"
                    size="lg"
                    class="shrink-0 !rounded-full"
                    :aria-label="action.label"
                    @click="action.onClick"
                  >
                    <template #icon>
                      <span :class="action.icon" class="size-5" aria-hidden="true" />
                    </template>
                  </Button>
                </LockedActions>
              </div>
            </div>
            <div
              v-else-if="!readonly && thread.length && !thread?.at(-1)?.draft"
              class="flex items-center gap-2"
            >
              <LockedActions :locked="!!acting">
                <Button
                  v-for="action in replyForwardActions"
                  :key="action.label"
                  :icon-left="action.icon"
                  :label="action.label"
                  :tooltip="action.tooltip"
                  variant="outline"
                  @click="action.onClick"
                />
              </LockedActions>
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

  <div v-else class="flex h-full items-center justify-center">
    <div class="flex flex-col items-center space-y-3">
      <NoMails class="text-ink-gray-2 h-16 w-16" />
      <p class="text-ink-gray-4">
        {{ __('Select a conversation to read it.') }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onLongPress } from '@vueuse/core'
import { Avatar, Badge, Button, LoadingIndicator, Popover, toast } from 'frappe-ui'
import {
  computed,
  defineAsyncComponent,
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
import DeliveryStatusBanner from '@/apps/mail/components/DeliveryStatusBanner.vue'
import DraftBadge from '@/apps/mail/components/DraftBadge.vue'
import EmailContent from '@/apps/mail/components/EmailContent.vue'
import HiddenImagesBanner from '@/apps/mail/components/HiddenImagesBanner.vue'
import NoMails from '@/apps/mail/components/Icons/NoMails.vue'
import { LazyComposeMailEditor } from '@/apps/mail/components/lazyComposeEditor'
import LoadError from '@/apps/mail/components/LoadError.vue'
import LockedActions from '@/apps/mail/components/LockedActions.vue'
import MailActions from '@/apps/mail/components/MailActions.vue'
import MailDate from '@/apps/mail/components/MailDate.vue'
import MailDetails from '@/apps/mail/components/MailDetails.vue'
import MailDetailsPopover from '@/apps/mail/components/MailDetailsPopover.vue'
import MailThreadSkeleton from '@/apps/mail/components/MailThreadSkeleton.vue'
import MessageReactions from '@/apps/mail/components/MessageReactions.vue'
import DraftCard from '@/apps/mail/components/mobile/DraftCard.vue'
import QuickReplyLoading from '@/apps/mail/components/mobile/QuickReplyLoading.vue'
import PlainTextBody from '@/apps/mail/components/PlainTextBody.vue'
import ReplyReminderStrip from '@/apps/mail/components/ReplyReminderStrip.vue'
import ScreenerThreadBanner from '@/apps/mail/components/Screener/ScreenerThreadBanner.vue'
import SenderCard from '@/apps/mail/components/SenderCard.vue'
import SendMail from '@/apps/mail/components/SendMail.vue'
import ThreadDivider from '@/apps/mail/components/ThreadDivider.vue'
import ThreadHeader from '@/apps/mail/components/ThreadHeader.vue'
import ThreadStrip from '@/apps/mail/components/ThreadStrip.vue'
import UndeliveredBanner from '@/apps/mail/components/UndeliveredBanner.vue'
import WrappingAddress from '@/apps/mail/components/WrappingAddress.vue'
import { openComposePage, type PendingCompose } from '@/apps/mail/composables/composeHandoff'
import {
  closeComposeWindow,
  composeWindowDraft,
  isComposeWindowOpen,
} from '@/apps/mail/composables/useComposeWindow'
import {
  noteThreadDraftsShown,
  savedSince,
  takeDraftCopy,
} from '@/apps/mail/composables/useDraftRecovery'
import { useFirstTimeSenders } from '@/apps/mail/composables/useFirstTimeSenders'
import { useMessageReactions } from '@/apps/mail/composables/useMessageReactions'
import { useReplyReminder } from '@/apps/mail/composables/useReplyReminder'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { useThreadReload } from '@/apps/mail/composables/useThreadReload'
import { SETTLE_MS, type ThreadSwipe } from '@/apps/mail/composables/useThreadSwipe'
import { useUnsubscribe } from '@/apps/mail/composables/useUnsubscribe'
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
  UserResource,
} from '@/apps/mail/types'
import {
  analyzeRemoteAssets,
  asDraftRecipients,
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
  raiseOptimisticToast,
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
import { useActingProgress } from '@/apps/mail/utils/conversationActs'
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
import { escapeHtml } from '@/apps/mail/utils/html'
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
import { lockedHereFor } from '@/apps/mail/utils/runningActs'
import { sanitizeMailToQuote } from '@/apps/mail/utils/sanitizeEmail'
import { returnedStrip } from '@/apps/mail/utils/snoozeTimes'
import { submissionRow } from '@/apps/mail/utils/submission'
import {
  foldedNames,
  holdNewestOpen,
  isCollapsed as isCollapsedIn,
  lastMessageOf,
  nextFoldBatch,
  stillFolded,
} from '@/apps/mail/utils/threadFolding'
import { closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'
import { UNIFIED_ROUTE, UNIFIED_THREAD_ROUTE } from '@/apps/mail/utils/unifiedFolders'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import { appDocumentTitle, usePageTitle } from '@/platform/page-meta'
import { liftToastsOver } from '@/platform/phone-chrome'
import { StarredIcon } from '@/platform/starred-icon'
import type { SwipeOffset } from '@/platform/swipe-gesture'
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
  marksSeen = true,
  swipe,
  beside,
  account,
  accountAddress,
  landOn,
} = defineProps<{
  mailbox: string
  threadID?: string
  threads: string[]
  threadsLoading?: boolean
  listed?: Thread
  landOn?: string
  canGoNext?: boolean
  returned?: boolean
  noReply?: boolean
  snoozedAt?: string | null
  returnedAt?: string | null
  account?: string
  accountAddress?: string
  readonly?: boolean
  marksSeen?: boolean
  swipe?: ThreadSwipe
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

const pressedDraft = ref<string | null>(null)
const pressDraft = (event: PointerEvent, name: string, isDraft: boolean) => {
  const onButton = event.target instanceof Element && !!event.target.closest('button')
  if (isMobile.value && isDraft && !onButton) pressedDraft.value = name
}
const trackStyle = computed(() => {
  const dx = swipe?.dx ?? 0
  if (!beside && !dx && !swipe?.settling) return undefined
  return {
    transform: `translateX(calc(${(beside ?? 0) * 100}% + ${dx}px))`,
    transition: swipe?.settling ? `transform ${SETTLE_MS}ms ease-out` : undefined,
  }
})
const viewAllFrom = (email: string) =>
  router.push(mailSearchRoute(scopeAccountId.value, { from: email }))
const { requestCompose } = useComposeMail()
const senderCardFor = ref<string | null>(null)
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
const dayjs = inject<typeof import('dayjs')>('$dayjs')
if (!dayjs) throw new Error('Missing required date formatter provider')
const scope = provideAccountScope(() => account)
const { accountId: scopeAccountId, identities, screenedAddresses, mailboxIds } = scope

const isSenderBlocked = (email: string) =>
  !!screenedAddresses.value.data?.some(
    (a: ScreenedAddress) => a.action === 'Spam' && matchesScreenedValue(email, a.email),
  )

const { blocksImagesFrom, isScreenedIn } = useRemoteImageRule(scope)
const shouldBlockImages = (mail: { from_email: string }) => blocksImagesFrom(mail.from_email)
const { dataTheme } = useTheme()
const route = useRoute()
const router = useRouter()
const threadContainerRef = useTemplateRef('threadContainer')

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
const user = inject<UserResource>('$user')
if (!user) throw new Error('Missing required user provider')
const mailsByDay = computed(() => {
  const groups: { date: string; mails: Mail[] }[] = []
  for (const mail of thread.value || []) {
    const day = dayjs(mail.received_at || undefined).format('YYYY-MM-DD')
    const last = groups.at(-1)
    if (last && last.date === day) last.mails.push(mail)
    else groups.push({ date: day, mails: [mail] })
  }
  return groups
})
const daysHeaded = computed(
  () =>
    !isMobile.value &&
    mailsByDay.value.length > 1 &&
    !!user.data.group_by_date &&
    !isFolding.value &&
    foldedNames(thread.value || []).length > 0,
)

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
const newToReader = reactive(new Set<string>())
const noteNewToReader = (mails: Mail[]) =>
  mails.forEach((mail) => !mail.draft && !isMailSeen(mail) && newToReader.add(mail.id))
const isNewHere = (mail: Mail) => !mail.draft && (newToReader.has(mail.id) || !isMailSeen(mail))
const isSomeSeen = computed(() => (thread.value || []).some((m) => !isNewHere(m)))
const unseenCount = computed(() => (thread.value || []).filter(isNewHere).length)

const isDraftAlone = computed(() => thread.value.length === 1 && !!thread.value[0]?.draft)
const firstUnseenMail = computed(() => thread.value?.find(isNewHere)?.id)
const unseenMessage = computed(() =>
  unseenCount.value === 1
    ? __('1 new message')
    : __('{0} new messages', [String(unseenCount.value)]),
)
const shouldShowUnseenMarker = (id: string) =>
  isSomeSeen.value && firstUnseenMail.value && id == firstUnseenMail.value

const goToMailbox = () =>
  router.push(
    route.name === UNIFIED_THREAD_ROUTE
      ? { name: UNIFIED_ROUTE, params: { folder: route.params.folder }, query: route.query }
      : { name: 'mail-mailbox', params: { mailbox }, query: route.query },
  )

const thread = ref<Mail[]>([])

const replyReminder = useReplyReminder(
  () => scopeAccountId.value,
  () => threadID,
  () => thread.value ?? [],
  () => mailboxIds.value.sent,
)
const now = useMinuteClock()
const returnedText = computed(() =>
  returnedStrip(noReply, snoozedAt, returnedAt, replyReminder.lastSentAt.value, now.value),
)
const hasStrip = computed(() => !readonly && (returned || !!replyReminder.remindAt.value))
const remindReply = (at: string) => replyReminder.remind(at).catch(raiseError)
usePageTitle(() =>
  threadID && thread.value.length && !beside
    ? appDocumentTitle(thread.value[0].subject || __('[No subject]'), 'Mail')
    : '',
)
const openInput = (): OpenInput | false => {
  if (!threadID) return false
  const input: OpenInput = {
    account: scopeAccountId.value,
    thread_id: threadID,
    view: mailbox || null,
  }
  if (mailbox === 'search' && landOn) input.match = landOn
  return input
}
const conversation = useQuery(api.mail.threads.open, openInput)
type Opened = OutputOf<typeof api.mail.threads.open>
const latest = shallowRef<Opened>()
const acting = useActingProgress(
  () =>
    (listed ? listed.acting : latest.value?.acting) ??
    lockedHereFor(scopeAccountId.value, threadID),
  () => readAgain(),
)
const locked = computed(() => readonly || !!acting.value)
watch(
  () => conversation.data,
  (opened) => (latest.value = opened),
  { immediate: true },
)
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

const fill = (mail: Mail) => {
  const bare = mail.has_body === 0
  fillContent(scopeAccountId.value, mail)
  if (!bare || mail.has_body === 0) return
  mail.groupedRecipients = getGroupedRecipients(mail.recipients, false)
  if (mail.draft && !draftMails[mail.name]) populateDraftMails(mail)
}
watchEffect(() => thread.value.forEach(fill))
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
watch(
  () =>
    thread.value.filter((mail) => mail.has_body === 0 && !collapsedMailNames.value.has(mail.name)),
  (bare) => {
    const asked = bare.filter((mail) => !unreadable.has(mail.id))
    if (asked.length) void readBodies(asked.map((mail) => mail.id))
  },
)
const openedNames = reactive(new Set<string>())
watchEffect(() => thread.value.forEach((mail) => !isCollapsed(mail) && openedNames.add(mail.name)))
const withWholeBody = async (mail: Mail) => {
  if (mail.clipped || mail.has_body === 0)
    await readContents(scopeAccountId.value, [mail.id], { full: true })
  fill(mail)
  return mail
}
const viewEntireMessage = (mail: Mail) => void withWholeBody(mail).catch(raiseError)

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

const removedMailIds = new Set<string>()
const {
  isHeld: isHeldDraft,
  heldDrafts,
  takeRestoredDraft,
  holdDraft,
  releaseDraft,
} = useDiscardingDrafts()
watch(heldDrafts, (now, before) => {
  const released = [...before].filter((id) => !now.has(id))
  const source = sourceMessages() ?? []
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

const sourceMessages = (): Mail[] | undefined => {
  const opened = latest.value
  if (!opened || opened.thread_id !== threadID) return undefined
  keepContents(scopeAccountId.value, opened.messages)
  return opened.index.map((entry) =>
    mailOf(scopeAccountId.value, opened.thread_id, entry, folderNames.value),
  )
}
let landsPending = true
const searchTerm = computed(() =>
  mailbox === 'search'
    ? (
        ((Array.isArray(route.query.text) ? route.query.text[0] : route.query.text) ?? '') ||
        ''
      ).trim()
    : '',
)
const isMatch = (mail: Mail) => !!landOn && mailCopyIds(mail).includes(landOn)
const landingMail = (data: Mail[]): Mail | null | undefined => {
  if (landOn) {
    const match = data.find(isMatch)
    if (!match) return undefined
    match.collapsed = false
    foldedAway.value = foldedAway.value.filter((name) => name !== match.name)
    return match
  }
  if (mailbox === 'search') return undefined
  if (!mailboxIds.value.drafts) return undefined
  if (mailbox !== mailboxIds.value.drafts) return null
  const draft = data.find((mail) => mail.draft)
  return draft && data.length > 1 ? draft : undefined
}
const scrollToLanding = (data: Mail[]): boolean => {
  const landing = landingMail(data)
  if (landing === undefined) return false
  if (landing === null || landing === data[0]) return true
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
const foldersIn = computed(() => {
  const folders = scope.mailboxes.value
  return !!folders.data || !!folders.error
})
const loadThread = () => {
  if (!threadID) return
  const source = sourceMessages()
  if (!source?.length) return
  if (!readonly && !foldersIn.value) return
  const data = transformThreadMails(source)
  if (!data.length) {
    if (beside) return
    noteThreadDraftsShown()
    goToMailbox()
    emit('reloadMails')
    return
  }
  thread.value = data
  noteNewToReader(data)
  setCollapsedGroup(data)
  if (landsPending && scrollToLanding(thread.value)) landsPending = false

  const held = composeWindowDraft()
  if (!beside && held && data.some((mail: Mail) => mail.id === held) && !data.some(isPoppedOut))
    closeComposeWindow()
  data.forEach((mail) => {
    if (mail.draft) {
      mail.groupedRecipients = getGroupedRecipients(mail.recipients, false)
      populateDraftMails(mail)
    }
  })
  if (!beside) noteThreadDraftsShown()

  markSeen(source)
}
const markSeen = (source: Mail[]) => {
  if (!marksSeen || beside || locked.value) return
  if (threadID) closeThreadNotifications(router, scopeAccountId.value, [threadID])
  if (source.flatMap(mailCopies).some((copy) => !copy.seen)) setThreadSeen(true)
}
watch(
  () => beside,
  (now) => {
    if (now) return closeQuickReply()
    const source = sourceMessages()
    if (source?.length) markSeen(source)
  },
)

const setThreadSeen = (seen: boolean) => {
  const ids = (sourceMessages() ?? thread.value).flatMap(mailCopyIds)
  emit('setSeen', seen, ids)
}

const handleSyncUnseen = (ids: string[]) => {
  const markUnseen = (copy: MailCopy) => {
    if (ids.includes(copy.id)) copy.seen = 0
  }
  thread.value.flatMap(mailCopies).forEach(markUnseen)
  emit('syncUnseen', ids)
}

const syncWithSource = (source = sourceMessages()) => {
  if (!source?.length) return

  const freshByCopy = byCopyId(source)
  thread.value.forEach((mail) => {
    const found = freshByCopy.get(mail.id)
    if (!found) return
    const { message: fresh, copy } = found
    mail.mailboxes = copy.mailboxes
    mail.unscreened = fresh.unscreened
    mail.flagged = copy.flagged
    mail.seen = copy.seen
    mail.pinned_in = fresh.pinned_in
    mail.reactions = fresh.reactions
    mail.duplicates = copiesBeside(fresh, mail.id)
  })

  if (isMobile.value && !quickDraft.value) {
    const draftIds = (mails: Mail[]) =>
      mails
        .flatMap((mail) => (mail.draft ? [mail.id] : []))
        .sort()
        .join()
    if (draftIds(transformThreadMails(source)) !== draftIds(thread.value)) return loadThread()
  }

  const present = new Set(transformThreadMails(source).flatMap(mailCopyIds))
  const gone = thread.value.filter(
    (mail) =>
      !mail.draft &&
      !mail.name.startsWith('draft') &&
      !mailCopyIds(mail).some((id) => present.has(id)),
  )
  if (gone.length) thread.value = thread.value.filter((mail) => !gone.includes(mail))

  const existing = new Set(thread.value.flatMap(mailCopyIds))
  const additions = transformThreadMails(source).filter(
    (mail) => !existing.has(mail.id) && !mail.draft,
  )
  if (!additions.length) return
  noteNewToReader(additions)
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
const refreshInPlace = () => {
  emit('reloadMails')
  if (threadID) void conversation.refetch().catch(() => {})
}
const showSent = async (draft?: string) => {
  const opened = threadID
  const reread = opened ? await conversation.refetch().catch(() => undefined) : undefined
  emit('reloadMails')
  if (draft ? !thread.value.some((mail: Mail) => mail.name === draft) : threadID !== opened) return
  if (draft) dropDraftCard(draft)
  if (reread?.index.length) syncWithSource()
  if (!thread.value.length) goToMailbox()
}
const foldedAway = ref<string[]>([])
const isFolding = computed(() => collapsedMailNames.value.size > 0)
const resetCollapsedGroup = () => (foldedAway.value = [])
const setCollapsedGroup = (data: Mail[]) => (foldedAway.value = foldedNames(data, landOn))
const foldLabel = computed(() =>
  __('{0} more messages', [
    String(thread.value.filter((mail) => collapsedMailNames.value.has(mail.name)).length),
  ]),
)
const unfolding = ref(false)
const expandFold = async () => {
  if (unfolding.value) return
  const batch = new Set(nextFoldBatch(thread.value, collapsedMailNames.value))
  unfolding.value = true
  try {
    await readBodies(thread.value.filter((mail) => batch.has(mail.name)).map((mail) => mail.id))
  } finally {
    unfolding.value = false
  }
  const container = threadContainerRef.value
  const fold = container?.querySelector<HTMLElement>('[data-fold]')
  const before = fold?.getBoundingClientRect().top
  foldedAway.value = foldedAway.value.filter((name) => !batch.has(name))
  if (!container || before === undefined || !collapsedMailNames.value.size) return
  void nextTick(() => {
    const after = container.querySelector<HTMLElement>('[data-fold]')?.getBoundingClientRect().top
    if (after !== undefined) container.scrollTop += after - before
  })
}
const firstMailOfCollapsedGroup = computed(
  () => thread.value?.find((m) => collapsedMailNames.value.has(m.name))?.name ?? null,
)
const filterRelevantMails = (mail: Mail) => {
  if (mailbox === 'search') return true
  const mailboxes = mail.mailboxes.map((m) => m.mailbox_id)
  const { trash, junk } = mailboxIds.value
  if (mailbox === trash) return mailboxes.includes(trash)
  if (mailbox === junk) return !!mail.junk || mailboxes.includes(junk)
  return !mailboxes.includes(trash) && !mail.junk
}

const { isFirstTime, asksBeforeLinks, openLink } = useFirstTimeSenders(
  () => scopeAccountId.value,
  () => thread.value,
  () => latest.value?.first_time,
  (mail) => isWaiting(mail),
  (mail) => isAccepted(mail),
)

const {
  offers: offersUnsubscribe,
  isUnsubscribed,
  unsubscribe,
} = useUnsubscribe(
  () => scopeAccountId.value,
  () =>
    readonly
      ? []
      : thread.value.filter(
          (mail) => !collapsedMailNames.value.has(mail.name) && !isCollapsed(mail),
        ),
  (mail) =>
    isReceived(mail, mailboxIds.value.sent) &&
    !mail.junk &&
    mailbox !== mailboxIds.value.junk &&
    !isWaiting(mail),
  (mail, url) => openLink(mail, url, { orBlock: () => blockSender(mail) }),
)

const screener = useScreener()
const screenedSenders = computed(() => {
  if (readonly || !screener.isActive(scopeAccountId.value)) return []
  const senders = new Map<string, { email: string; name: string }>()
  for (const mail of thread.value)
    for (const email of screener.waitingSenders(mail, scopeAccountId.value))
      if (!senders.has(email.toLowerCase()))
        senders.set(email.toLowerCase(), { email, name: mail.from_name })
  return [...senders.values()]
})
const isWaiting = (mail: Mail) =>
  screenedSenders.value.some(
    (sender) => sender.email.toLowerCase() === (mail.from_email || '').toLowerCase(),
  )
const screenerMail = computed(() => {
  if (!screenedSenders.value.length) return undefined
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
const isTrustedHere = (email: string) =>
  [...trustedHere.value].some((value) => matchesScreenedValue(email, value))
const isAccepted = (mail: Mail) => isTrustedHere(mail.from_email) || isScreenedIn(mail.from_email)
const isNamedInBanner = (mail: Mail) =>
  mail.name === screenerMail.value && screenedSenders.value.length === 1 && isWaiting(mail)
const showsAddress = (mail: Mail) => !isAccepted(mail) && !isNamedInBanner(mail)
const isBlocked = (mail: Mail) =>
  !imagesShownIn.value.has(mail.name) && !isTrustedHere(mail.from_email) && shouldBlockImages(mail)
const hiddenImagesByMail = computed(() => {
  const held = new Map<string, number>()
  for (const mail of thread.value.filter(isBlocked)) {
    const assets = analyzeRemoteAssets(mail.html_body)
    if (assets.hasRemote) held.set(mail.name, assets.images)
  }
  return held
})
const heldBeside = computed(() =>
  beside
    ? new Set(
        thread.value
          .filter((mail) => !isBlocked(mail) && analyzeRemoteAssets(mail.html_body).hasRemote)
          .map((mail) => mail.name),
      )
    : new Set<string>(),
)
watch(screener.version, () =>
  screenedAddresses.value
    .refetch()
    .then(() => (trustedHere.value = new Set()))
    .catch(() => {}),
)

const asScreenable = (senders: { email: string }[]) =>
  senders.map((sender) => ({ from_email: sender.email, unscreened: 1 as const }))

const allowSenders = async (emails = screenedSenders.value.map((sender) => sender.email)) => {
  if (!emails.length) return
  emails.forEach(trustHere)
  await screener.allow(emails, { account: scopeAccountId.value })
  reload()
}

const allowDomain = async (domain: string) => {
  trustHere(domain)
  await screener.allow([domain], {
    account: scopeAccountId.value,
    message: __('{0} marked as trusted', [domain.slice(1)]),
  })
  reload()
}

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

const onMoveThread = (to: string) => {
  if (screenedSenders.value.length && to === mailboxIds.value.junk) return denySenders()
  emit('moveThread', to)
}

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

const allowOnReply = () => {
  const senders = screenedSenders.value
  if (!senders.length) return
  senders.forEach((sender) => trustHere(sender.email))
  screener.acceptWithUndo(asScreenable(senders), undefined, scopeAccountId.value)
}

let forceReload = false
const reload = () => {
  if (!threadID) {
    forceReload = true
    return emit('reloadMails')
  }
  forceReload = true
  void conversation.refetch().catch(() => {})
  emit('reloadMails')
}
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
const rederive = () => {
  if (forceReload || !thread.value.length) {
    forceReload = false
    loadThread()
    return
  }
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
    if (!threadID) {
      showSendModal.value = false
      focusedDraft.value = undefined
      poppedOutDraftId.value = undefined
    }
    loadThread()
  },
)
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
function unblockEmailAddressSubmit(email: string) {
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
const ownEmails = computed(
  () => new Set((identities.value.data ?? []).map((identity) => identity.email.toLowerCase())),
)
const withNewestMail = (act: (mail: Mail) => Promise<void>) => {
  const newest = thread.value.at(-1)
  if (newest) return act(newest)
}
const replyToNewest = () => void withNewestMail(reply)
const replyLabel = computed(() => {
  const last = thread.value.at(-1)
  if (!last || ownEmails.value.has(last.from_email.toLowerCase())) return __('Reply')
  return __('Reply to {0}', [(last.from_name || last.from_email).split(/\s+/)[0]])
})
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
      onClick: () => withNewestMail(reply),
      icon: 'lucide-reply',
    },
    {
      label: __('Reply all'),
      tooltip: __('Reply all (Shift+R)'),
      onClick: () => withNewestMail(replyAll),
      icon: 'lucide-reply-all',
      condition: thread.value.slice(-1).some(showReplyAll),
    },
    {
      label: __('Forward'),
      tooltip: __('Forward (F)'),
      onClick: () => withNewestMail(forward),
      icon: 'lucide-forward',
    },
  ].filter((action) => action.condition !== false),
)
const showMailDetails = ref<string>()
const filteredAttachments = (mail: Mail) =>
  mail.attachments.filter(
    (a: Attachment) => a.disposition === 'attachment' || !a.type.startsWith('image/'),
  )

const holdsSent = ref(false)
watch(
  () =>
    thread.value.some(
      (m) => !m.draft && m.mailboxes.some((b) => b.mailbox_id === mailboxIds.value.sent),
    ),
  (holds) => (holdsSent.value = holds),
  { immediate: true },
)
const sentSubmissions = useQuery(api.mail.scheduled.list, () =>
  !readonly && threadID && holdsSent.value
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

const bodyViews = ref<Record<string, BodyView>>({})
const onBodyAdaptable = (mail: Mail, adaptable: boolean) => {
  if (!adaptable) delete bodyViews.value[mail.name]
  else bodyViews.value[mail.name] ??= 'adapted'
}
const toggleAsSent = (mail: Mail) => {
  const view = bodyViews.value[mail.name]
  if (view) bodyViews.value[mail.name] = view === 'asSent' ? 'adapted' : 'asSent'
}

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
  } finally {
    downloadingZipMail.value = null
  }
}
const lastMessage = computed(() => lastMessageOf(thread.value))
const isCollapsed = (mail: Mail) => isCollapsedIn(mail, lastMessage.value)
const showReplyAll = (mail: Mail) =>
  !mail.draft &&
  !!mail.groupedRecipients?.to?.concat(mail.groupedRecipients.cc).some((m) => !isUserEmail(m.email))
const newerOnThisDevice = (id: string) => {
  const name = user.data?.name
  if (!name || beside || readonly) return undefined
  return (
    takeDraftCopy({ user: name, account: scopeAccountId.value, id }, { opens: !isMobile.value }) ??
    savedSince(scopeAccountId.value, id)
  )
}
const populateDraftMails = (mail: Mail) => {
  const restored = takeRestoredDraft(mail.id) ?? newerOnThisDevice(mail.id)
  if (restored)
    return (draftMails[mail.name] = {
      ...restored,
      name: mail.name,
      saved_at: restored.saved_at ?? mail.received_at,
    })
  if (mail.has_body === 0) delete draftMails[mail.name]
  else draftMails[mail.name] = composeOfDraft(mail)
}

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
    if (isMobile.value) return openQuickReply(name)
    const index = thread.value.indexOf(mail)
    const draft = thread.value.find((m: Mail) => m.name === name)
    if (index !== -1 && !draft)
      thread.value.splice(index + 1, 0, {
        ...draftMails[name],
        name,
        id: draftDetails.id ?? '',
        message_id: '',
        thread_id: '',
        from_name: '',
        from_email: draftDetails.from_email ?? '',
        subject: draftDetails.subject ?? '',
        preview: '',
        html_body: draftDetails.html_body ?? '',
        text_body: '',
        received_at: '',
        flagged: 0,
        seen: 0,
        junk: 0,
        mailboxes: [],
        recipients: [],
        reply_to: [],
        attachments: draftDetails.attachments ?? [],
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
const dropDraftCard = (name: string) => {
  delete draftMails[name]
  thread.value = thread.value.filter((mail: Mail) => mail.name !== name)
}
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
const draftSender = (mail: Mail) =>
  mail.from_name || identityOf(mail.from_email)?._name || mail.from_email
const signatureOf = (email?: string) => identityOf(email)?.html_signature ?? undefined
const discardLocalDraft = (mail: string) => {
  dropDraftCard(mail)
  if (mailbox === mailboxIds.value.drafts && !thread.value.some((m: Mail) => m.draft)) goToMailbox()
}

const handleKeydown = (e: KeyboardEvent) => {
  if (locked.value || beside || !isMailRoute(route)) return
  if (!e.key) return
  const key = e.key.toLowerCase()
  if (key === 'p' && (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey) {
    if (isOverlayPresent() || !printableMails.value.length) return
    e.preventDefault()
    printThread()
    return
  }
  if (shouldIgnoreKeypress(e)) return
  const lastMail = thread.value?.at(-1)
  if (!lastMail || lastMail.draft) return

  if (key === 'r') {
    e.preventDefault()
    if (e.shiftKey) replyAll(lastMail)
    else reply(lastMail)
    return
  }

  if (key === 'f') {
    e.preventDefault()
    forward(lastMail)
  }
}
onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))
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
    thread.value?.forEach((mail: Mail) => {
      if (mail.mailboxes.length > 1)
        mail.mailboxes = mail.mailboxes.filter((m) => m.mailbox_id !== mailboxId)
    })
}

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
      if (removed.thread_id === threadID) thread.value.splice(idx, 0, removed)
    },
  }
}
const dropMail = (mailId: string) => {
  const { emptied, rollback } = removeMailFromView(mailId)
  if (emptied) goToMailbox()
  return rollback
}
const blockSender = (mail: Mail) => {
  const account = scopeAccountId.value
  const from_emails = [mail.from_email]
  const ids = mailCopyIds(mail)
  const putBack = dropMail(mail.id)
  const landed = client
    .mutation(api.mail.screening.block, { account, from_emails, ids })
    .then((blocked) => blocked.inbox)
  void landed.catch((error) => {
    putBack()
    raiseError(error)
  })
  screener.raiseBlocked(
    from_emails,
    () => {
      putBack()
      const back = Promise.all([
        client.mutation(
          api.mail.screening.remove,
          { account, emails: from_emails },
          { silent: true },
        ),
        client.mutation(api.mail.messages.spam, { account, ids, spam: false }, { silent: true }),
      ]).then(() => handleReload(true))
      raiseOptimisticToast(back, { onClick: __('Sender unblocked') })
    },
    landed,
    account,
  )
}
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
const QuickReply = defineAsyncComponent({
  loader: async () => (await import('@/apps/mail/components/mobile/QuickReply.vue')).default,
  loadingComponent: QuickReplyLoading,
  onError: (error, _retry, fail) => {
    handleLoadFailure(error)
    if (!paneGone && quickDraft.value) {
      closeQuickReply()
      toast.error(__('Could not open the reply. Check your connection, then reload the page.'))
    }
    fail()
  },
})
const composeWindow = useTemplateRef('composeWindow')

const poppedOutDraftId = ref<string>()
watch(
  () => composeWindow.value?.mail?.id,
  (id) => id && (poppedOutDraftId.value = id),
)

const isDraftInWindow = (mail: Mail) => {
  if (!mail.draft) return false
  if (mail.name === focusedDraft.value) return true
  return !!poppedOutDraftId.value && mail.id === poppedOutDraftId.value
}

const isPoppedOut = (mail: Mail) =>
  showSendModal.value && !!focusedDraft.value && isDraftInWindow(mail)

const takeBackDraft = () => {
  const name = focusedDraft.value
  if (!name || !draftMails[name] || !thread.value.some((mail: Mail) => mail.name === name)) return
  const draft = composeWindow.value?.passOn()
  if (draft) draftMails[name] = { ...draftMails[name], ...draft, name }
}
watch(showSendModal, (open) => !open && takeBackDraft(), { flush: 'sync' })

const dropPoppedOutDraft = () => {
  if (!focusedDraft.value) return
  delete draftMails[focusedDraft.value]
  thread.value = thread.value.filter((m: Mail) => !isDraftInWindow(m))
}
const popOutDraft = (mail: ComposeMailData, startAt?: PendingCompose['startAt']) => {
  if (!mail.name) return
  draftMails[mail.name] = mail

  if (isMobile.value) {
    openComposePage(router, scopeAccountId.value, mail, startAt)
    return
  }

  poppedOutDraftId.value = mail.id
  focusedDraft.value = mail.name
  showSendModal.value = true
}
const replyIsland = useTemplateRef<HTMLElement>('replyIsland')
liftToastsOver(replyIsland)
const quickDraft = ref<string>()
const quickKey = ref(0)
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
let paneGone = false
onUnmounted(() => (paneGone = true))
const reloadAfterQuickReply = (writtenIn: string) => () => {
  if (!paneGone && writtenIn === threadID) return reload()
  requestThreadReload(writtenIn)
  requestRowReload(writtenIn)
}
watch(
  () => threadID,
  () => closeQuickReply(),
)

const getSourceMail = (mail: string) =>
  thread.value.find((m: Mail) => m.name === mail.split(':')[1])
const withSourceMail = (draft: string, act: (mail: Mail) => Promise<void>) => {
  const source = getSourceMail(draft)
  if (source) return act(source)
}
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
    ? asDraftRecipients(mail.groupedRecipients?.to)
    : mail.reply_to.length
      ? asDraftRecipients(mail.reply_to)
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
      to: asDraftRecipients(mail.groupedRecipients?.to),
      cc: asDraftRecipients(mail.groupedRecipients?.cc),
    }
  else
    return {
      to: mail.reply_to.length
        ? asDraftRecipients(mail.reply_to)
        : [
            {
              email: mail.from_email,
              display_name: mail.from_name || undefined,
            },
          ],
      cc: asDraftRecipients([
        ...(mail.groupedRecipients?.to ?? []),
        ...(mail.groupedRecipients?.cc ?? []),
      ]).filter((r) => !isUserEmail(r.email)),
    }
}

const identityOf = (email?: string) =>
  identities.value.data?.find((i: Identity) => i.email.toLowerCase() === email?.toLowerCase())
const getIdentityEmail = (email?: string) => identityOf(email)?.email
const isUserEmail = (email: string) => !!getIdentityEmail(email)

const getReplyIdentityEmail = (mail: Mail) => {
  const { to = [], cc = [], bcc = [] } = mail.groupedRecipients ?? {}
  return getIdentityEmail(
    [mail.from_email, ...[...to, ...cc, ...bcc].map((r) => r.email)].find(isUserEmail),
  )
}

const offersEvents = (mail: Mail) => !readonly && !mail.draft
const openNewEvent = useNewEventDialog()
const createEventAt = (mail: Mail, date: NamedDate) => void openNewEvent(eventFromMail(mail, date))

const getPlainTextBody = (mail: Mail) => decodeHtmlEntities(mail.html_body || mail.text_body || '')

const bodyHtml = (mail: Mail) => {
  if (hasHtmlContent(mail.html_body)) return mail.html_body
  const text = getPlainTextBody(mail)
  return `<div style="white-space: pre-wrap">${text ? plainTextToHtml(text) : '&nbsp;'}</div>`
}
const getBodyContent = (mail: Mail) => containEmailHtml(sanitizeMailToQuote(bodyHtml(mail)))

const printed = (mail: Mail): PrintedMessage => {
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
const printableMails = computed(() => thread.value.filter((mail) => !mail.draft))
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
			On ${dayjs(mail.received_at).format('DD MMM YYYY [at] h:mm A')}, ${escapeHtml(mail.from_email)} wrote:
			<blockquote style="margin-left: 8px">
				${getBodyContent(mail)}
			</blockquote>
		</div>
	`

const getForwardHeader = (mail: Mail) => {
  const recipients = getGroupedRecipients(mail.recipients, true, true)
  return `
		<div>
			<br><br>
			---------- Forwarded message ---------<br>
			From: ${escapeHtml(mail.from_name ? `${mail.from_name} <${mail.from_email}>` : mail.from_email)}<br>
			Date: ${dayjs(mail.received_at).format('ddd, MMM D, YYYY [at] h:mm A')}<br>
			Subject: ${escapeHtml(mail.subject || '')}<br>
			To: ${escapeHtml(recipients.to)}<br>
			${recipients.cc ? `Cc: ${escapeHtml(recipients.cc)}<br>` : ''}
		</div>
	`
}
const getForwardedBody = (mail: Mail) =>
  `<div class="frappe_mail_fwd"><br><br>${getBodyContent(mail)}</div>`
</script>
