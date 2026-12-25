<template>
  <div ref="sheetRoot" class="sn-root">
    <div v-if="loadError" class="sn-load-error">
      <div class="sn-load-error-icon">
        <span class="lucide-file-warning size-14 text-ink-gray-4" aria-hidden="true" />
      </div>
      <h2 class="sn-load-error-title">
        <template v-if="loadError.kind === 'denied'">{{
          __("You don't have access to this sheet")
        }}</template>
        <template v-else-if="loadError.kind === 'missing'">{{
          __("this sheet doesn't exist")
        }}</template>
        <template v-else-if="loadError.kind === 'crashed'">{{
          __('This sheet stopped working')
        }}</template>
        <template v-else-if="loadError.kind === 'unmoved'">{{
          __("This sheet couldn't be moved to the new version")
        }}</template>
        <template v-else-if="loadError.kind === 'moving'">{{
          __('This sheet is still being moved to the new version')
        }}</template>
        <template v-else>{{ __("Couldn't open this sheet") }}</template>
      </h2>
      <p class="sn-load-error-sub">
        <template v-if="loadError.kind === 'denied'">{{
          __('Ask the owner to share it with you, then reload.')
        }}</template>
        <template v-else-if="loadError.kind === 'missing'">{{
          __('It may have been deleted, or the link is wrong.')
        }}</template>
        <template v-else-if="loadError.kind === 'crashed'">{{
          __('Reload to keep working. Edits from the last few seconds may not have been saved.')
        }}</template>
        <template v-else-if="loadError.kind === 'unmoved'">{{
          __('Download it as Excel, then import it again to keep working on it.')
        }}</template>
        <template v-else-if="loadError.kind === 'moving'">{{
          __('This can take up to an hour. Reload to try again.')
        }}</template>
        <template v-else>{{ loadError.message }}</template>
      </p>
      <Button
        v-if="['crashed', 'collab', 'moving'].includes(loadError.kind)"
        variant="solid"
        @click="reloadPage"
        >{{ __('Reload') }}</Button
      >
      <Button
        v-if="loadError.kind === 'unmoved'"
        variant="solid"
        :loading="isDownloadingUnmoved"
        @click="downloadUnmovedSheet"
        >{{ __('Download .xlsx') }}</Button
      >
      <Button
        v-if="!focused"
        :variant="
          ['crashed', 'collab', 'unmoved', 'moving'].includes(loadError.kind) ? 'subtle' : 'solid'
        "
        @click="emit('close')"
        >{{ __('Back to home') }}</Button
      >
    </div>

    <template v-else>
      <DefineTopbarStatus>
        <span v-if="saveError" class="sn-save-error">
          <Badge class="max-w-full" theme="red" variant="subtle" size="sm" :tooltip="saveError">
            <span class="truncate">{{ saveError }}</span>
          </Badge>
        </span>
        <Badge
          v-if="protectionNotice"
          theme="gray"
          variant="subtle"
          size="sm"
          :label="protectionNotice"
          :tooltip="protectionNotice"
        />
      </DefineTopbarStatus>
      <DefineTopbarActions>
        <FollowPill
          v-if="followedPerson"
          :name="followedPerson.full_name"
          :colour="followedPerson.colour"
          @stop="following.stop"
        />
        <div v-if="peopleHere.length" class="contents" data-follow-picker>
          <UsersBar :users="peopleHere" @pick="following.follow" />
        </div>
        <input
          ref="csvInputRef"
          name="csv-import"
          type="file"
          accept=".csv"
          style="display: none"
          @change="importCSV"
        />
        <input
          ref="xlsxInputRef"
          name="xlsx-import"
          type="file"
          accept=".xlsx,.xls,.xlsm,.ods"
          style="display: none"
          @change="importXLSX"
        />
      </DefineTopbarActions>

      <slot
        name="header"
        :view-only="viewOnly"
        :phone-menu="phoneMenu"
        :status="ReuseTopbarStatus"
        :actions="ReuseTopbarActions"
      />

      <div class="sn-body">
        <div class="sn-main">
          <SheetToolbar
            v-if="!phone && !collab.preparing.value"
            v-model:show-sort-filter="showSortFilter"
            v-model:border-color="borderColor"
            v-model:border-style="borderStyle"
            :read-only="viewOnly"
            :active-format="activeFormat"
            :number-format-dropdown-options="numberFormatDropdownOptions"
            :number-format-label="numberFormatLabel"
            :currency-dropdown-options="currencyDropdownOptions"
            :active-number-format-type="activeNumberFormatType"
            :active-currency-symbol="activeCurrencySymbol"
            :align-dropdown-options="alignDropdownOptions"
            :h-align-icon="hAlignIcon"
            :can-undo="canUndo"
            :can-redo="canRedo"
            :is-painting-format="isPaintingFormat"
            :text-wrap-dropdown-options="textWrapDropdownOptions"
            :text-wrap-icon="textWrapIcon"
            :font-family-dropdown-options="fontFamilyDropdownOptions"
            :font-family-label="activeFontFamilyLabel"
            :font-family-names="FONT_FAMILY_NAMES"
            :font-size-mixed="menuMarks.fontSize === null"
            :open-comments="openComments"
            @number-format="heldTools.toggleNumberFmt"
            @adjust-decimals="heldTools.adjustDecimals"
            @adjust-font-size="heldTools.adjustFontSize"
            @set-font-size="heldTools.setFontSize"
            @toggle-format="heldTools.toggleFmt"
            @set-color="heldTools.setColor"
            @undo="undo"
            @redo="redo"
            @toggle-format-painter="toggleFormatPainter"
            @merge="heldTools.toggleMerge"
            @apply-border="heldTools.applyBorder"
            @clear-formatting="heldTools.clearFormatting"
            @insert-link="openHyperlinkDialog()"
            @insert-chart="openChartDialog()"
          >
            <template #menus>
              <SheetMenuBar
                ref="menuBarRef"
                :menus="menuBar"
                :open-comments="openComments"
                @item-ran="_refocusGridAfterDialog"
              />
            </template>
          </SheetToolbar>

          <div class="sn-formula-row" :class="{ 'sn-formula-row--expanded': formulaBarExpanded }">
            <Tooltip :text="__('{0}: type a cell or range, then Enter', [nameBox])">
              <input
                ref="nameBoxRef"
                class="sn-cell-ref"
                name="name-box"
                :aria-label="__('Name box')"
                :value="nameBoxText"
                :style="{ '--sn-name-ch': nameBoxText.length + 1 }"
                spellcheck="false"
                autocomplete="off"
                @focus="$event.target.select()"
                @input="nameBoxTyped = $event.target.value"
                @keydown.enter.prevent="onNameBoxEnter"
                @keydown.esc.prevent="onNameBoxDone"
                @blur="nameBoxTyped = null"
              />
            </Tooltip>
            <span class="sn-formula-divider" aria-hidden="true" />
            <div class="sn-formula-wrap">
              <span class="sn-fx-label" aria-hidden="true">{{ __('fx') }}</span>
              <div
                class="sn-formula-field"
                :class="{ 'sn-formula-field--open': formulaRows > 1 && !formulaBarExpanded }"
                @focusin="formulaBarFocused = true"
                @focusout="formulaBarFocused = false"
              >
                <textarea
                  ref="formulaInputRef"
                  name="formula-bar"
                  data-ref-pick
                  :aria-label="__('Cell value or formula')"
                  class="sn-formula-input"
                  :rows="formulaRows"
                  wrap="off"
                  :value="formulaValue"
                  :readonly="viewOnly"
                  :placeholder="viewOnly ? '' : __('Enter value or formula')"
                  spellcheck="false"
                  autocomplete="off"
                  @input="onFormulaInput"
                  @keydown="onFormulaKey"
                  @blur="onFormulaBlur"
                />
              </div>
              <Button
                name="formula-bar-toggle"
                class="sn-formula-toggle"
                variant="ghost"
                size="xs"
                :icon="formulaBarExpanded ? 'lucide-chevron-up' : 'lucide-chevron-down'"
                :tooltip="
                  formulaBarExpanded ? __('Collapse formula bar') : __('Expand formula bar')
                "
                :aria-expanded="formulaBarExpanded"
                @mousedown.prevent
                @click="formulaBarExpanded = !formulaBarExpanded"
              />
              <div v-if="acVisible" class="sn-ac-list" :class="{ 'sn-ac-list--up': acUp }">
                <div
                  v-for="(item, i) in acItems"
                  :key="item.name + item.kind"
                  class="sn-ac-item"
                  :class="{ active: i === acIdx }"
                  @mousedown.prevent="commitAc(item)"
                >
                  <span class="sn-ac-name">{{ item.name }}</span>
                  <span v-if="item.kind === 'fn'" class="sn-ac-sig">{{
                    AC_FUNS.get(item.name)
                  }}</span>
                  <span v-else class="sn-ac-badge">{{ __('sheet') }}</span>
                </div>
              </div>
            </div>
          </div>

          <div
            v-if="collab.banner.value"
            class="flex min-h-[41px] shrink-0 items-center justify-between gap-3 border-b border-outline-gray-1 bg-surface-amber-2 px-5 py-1.5 text-sm text-ink-amber-7"
            role="status"
          >
            <p>
              {{ collab.banner.value.text
              }}<a
                v-if="collab.banner.value.link"
                :href="collab.banner.value.link.href"
                target="_blank"
                class="underline"
                >{{ collab.banner.value.link.label }}</a
              >{{ collab.banner.value.after }}
            </p>
            <Button
              v-if="collab.banner.value.canReload"
              size="sm"
              variant="ghost"
              :label="__('Reload')"
              @click="reloadPage"
            />
          </div>
          <SheetImportBanner v-if="importNotes" :notes="importNotes" @close="_closeImportNotes" />
          <SheetNotice v-if="collab.preparing.value" icon="lucide-hourglass" data-preparing-notice>
            {{ __('Preparing for editing…') }}
          </SheetNotice>
          <slot v-else name="banner" />

          <div
            ref="gridWrapRef"
            class="sn-grid-wrap"
            :class="{ 'sn-painting-format': isPaintingFormat }"
            @wheel.capture.passive="linkCard.open = false"
            @mousemove="remoteCursorNames.trackPointer"
            @mouseleave="remoteCursorNames.clearPointer"
          >
            <canvas ref="canvasRef" @mousedown="_startPainting" />
            <FollowFrame v-if="followedPerson && !focused" :colour="followedPerson.colour" />

            <div v-if="isInitialLoad && !isPreviewShown" class="sn-canvas-loading" aria-busy="true">
              <Spinner class="sn-canvas-loading-spinner" />
            </div>

            <div v-if="versionNotice" class="sn-version-notice" role="status">
              <p class="text-p-base text-ink-gray-7">{{ versionNotice }}</p>
            </div>

            <div v-if="pivotBuilding" class="sn-pivot-building" aria-busy="true">
              <Spinner class="sn-canvas-loading-spinner" />
              <span>{{ __('Building pivot…') }}</span>
            </div>

            <ChartOverlay
              :charts="chartList"
              :current-sheet="currentSheet"
              :get-source="getChartSource"
              :data-version="chartMatrixVersion"
              :selected-id="selectedChartId"
              :suppressed="chartDialogOpen"
              @select="selectChart"
              @edit="(id) => phone || openChartEdit(id)"
              @delete="(id) => phone || onChartDelete(id)"
              @refresh="onChartRefresh"
              @move="(id, at) => phone || onChartMove(id, at)"
              @resize="(id, size) => phone || onChartResize(id, size)"
            />

            <NotesPanel
              v-if="notesPanel.open"
              :groups="notesGrouped"
              :count="allNotes.length"
              :active-cell="activeCell"
              :current-sheet="currentSheet"
              @close="notesPanel.open = false"
              @add="addNoteFromPanel"
              @jump="jumpToNote"
            />

            <SplitTextPopover
              :open="splitText.open"
              :anchor="splitText.anchor"
              :selected="splitText.choice"
              @choose="onSplitChoose"
              @apply="onSplitApply"
              @cancel="onSplitCancel"
            />

            <LinkPreviewCard
              :open="linkCard.open"
              :anchor="linkCard.anchor"
              :url="linkCard.url"
              :preview="linkCard.preview"
              :can-edit="!readOnly"
              :offer-replace="linkCard.offerReplace"
              @enter="onLinkCardEnter"
              @leave="onLinkCardLeave"
              @open="openLinkCardUrl"
              @edit="editLinkCardCell"
              @unlink="unlinkLinkCardCell"
              @replace="replaceLinkWithTitle"
            />

            <div v-if="showSortFilter && !phone" class="sn-filter-overlay">
              <button
                v-for="col in visibleFilterCols"
                :key="col.col"
                class="sn-filter-btn"
                :class="{ active: filterConfig[col.col] }"
                :style="col.style"
                :aria-label="__('Filter column {0}', [String(colLabel(col.col))])"
                @click="openFilterPanel(col.col)"
              >
                <span
                  :class="filterConfig[col.col] ? 'lucide-funnel' : 'lucide-chevron-down'"
                  class="sn-filter-btn-icon"
                  aria-hidden="true"
                />
              </button>
            </div>

            <div
              v-for="cur in visibleRemoteCursors"
              :key="cur.user"
              class="sn-remote-cursor sn-peer"
              :class="{
                'sn-remote-cursor--moved': cur.justMoved,
                'sn-remote-cursor--labelled': cur.label,
                'sn-remote-cursor--folded': remoteCursorNames.isFolded(cur),
                'sn-remote-cursor--idle': remoteCursorNames.isIdle(cur),
                'sn-remote-cursor--label-idle': remoteCursorNames.isLabelIdle(cur),
              }"
              :style="[cur.style, remoteCursorNames.labelStyle(cur, gridWrapRef)]"
            >
              <span v-if="cur.label" class="sn-remote-cursor-label">{{ cur.label }}</span>
            </div>

            <div
              v-if="activePivotConfig && pivotHighlightStyle"
              class="sn-pivot-highlight"
              :style="pivotHighlightStyle"
              aria-hidden="true"
            />

            <Dropdown v-if="activePivotConfig && pivotFabStyle" :options="pivotBannerMenuOptions">
              <template #default="{ open }">
                <Button
                  class="sn-pivot-fab"
                  :variant="open ? 'subtle' : 'outline'"
                  size="xs"
                  icon="lucide-pencil"
                  :style="pivotFabStyle"
                  :aria-label="__('Pivot table options')"
                  :tooltip="__('Pivot table options')"
                />
              </template>
            </Dropdown>

            <FilterPanel
              v-if="filterPanel.open"
              :key="filterPanel.seq"
              :style="filterPanelStyle"
              :col="filterPanel.col"
              :all-values="filterPanel.allValues"
              :spec="filterPanel.spec"
              @sort="(dir) => doSort(filterPanel.col, dir)"
              @apply="applyFilter"
              @clear="clearFilterCol"
              @close="filterPanel.open = false"
            />
          </div>

          <div v-if="showAddRows && !phone" class="sn-addrows">
            <span class="sn-addrows-label">{{ __('Add') }}</span>
            <TextInput
              v-model="addRowsCount"
              name="add-rows-count"
              :aria-label="__('Number of rows to add')"
              class="w-20"
              type="number"
              size="sm"
              min="1"
              max="10000"
            />
            <span class="sn-addrows-label">{{ __('more rows at the bottom') }}</span>
            <Button
              variant="subtle"
              size="sm"
              icon-left="lucide-plus"
              :label="__('Add')"
              @click="doAddMoreRows"
            />
          </div>

          <SheetTabsBar
            ref="tabsBarRef"
            :read-only="viewOnly"
            :sheet-names="sheetNames"
            :current-sheet="currentSheet"
            :is-pivot-sheet="isPivotSheet"
            :tab-drag-over="tabDragOver"
            :tab-drag-name="tabDragName"
            :peers-by-sub-sheet="peersBySubSheet"
            :selection-stats="selectionStats"
            :tab-color="tabColors.get"
            :rename-sheet="renameSheetSoon"
            @add-sheet="heldTools.addSheet"
            @drag-start="onTabDragStart"
            @drag-end="onTabDragEnd"
            @drag-over="onTabDragOver"
            @tab-drop="onTabDrop"
            @tab-mousedown="onTabMousedown"
            @tab-click="onTabClick"
            @rename-end="_refocusGridAfterDialog"
            @tab-menu="_onTabMenu"
            @peer-click="following.follow"
          />
        </div>
        <slot name="aside" />
      </div>

      <SheetTabMenu
        v-if="tabMenu.open"
        :menu="tabMenu"
        :locked="tabMenuSheetLocked()"
        :can-delete="sheetNames.length > 1"
        :color="tabColors.get(tabMenu.name) ?? ''"
        :peers="peersBySubSheet.get(tabMenu.name) ?? []"
        :read-only="viewOnly"
        @go-to="goToPeerFromTabMenu"
        @rename="startTabRename(tabMenu.name)"
        @duplicate="whenOpen(doDuplicateSheet, tabMenu.name)"
        @toggle-protect="whenOpen(toggleSheetProtection, tabMenu.name)"
        @set-color="whenOpen(setTabColor, tabMenu.name, $event)"
        @close="tabMenu.open = false"
        @delete="whenOpen(doDeleteSheet, tabMenu.name)"
      />

      <SheetContextMenu
        v-if="contextMenu.open"
        :menu="contextMenu"
        :freeze-rows="freezeRows"
        :freeze-cols="freezeCols"
        :has-hidden-rows="manualHiddenRows.size > 0"
        :has-hidden-cols="manualHiddenCols.size > 0"
        :can-paste="clipboardHas"
        :range-protected="selectionHasProtectedRange()"
        :can-arrange="collab.canArrange.value"
        :row-count="_targetRows().count"
        :col-count="_targetCols().count"
        @close="contextMenu.open = false"
        @insert-row="doInsertRow"
        @insert-col="doInsertCol"
        @insert-many="(kind) => openInsertMany(kind, false)"
        @delete-row="doDeleteRow()"
        @delete-col="doDeleteCol()"
        @move-col-left="doMoveColLeft()"
        @move-col-right="doMoveColRight()"
        @auto-fit-row="doAutoFitRow()"
        @auto-fit-col="doAutoFitCol()"
        @hide-rows="doHideRows()"
        @hide-cols="doHideCols()"
        @unhide-all-rows="doUnhideAllRows()"
        @unhide-all-cols="doUnhideAllCols()"
        @freeze-row="doFreezeRow()"
        @freeze-col="doFreezeCol()"
        @unfreeze-rows="doUnfreezeRows()"
        @unfreeze-cols="doUnfreezeCols()"
        @paste-special="doPasteSpecial"
        @sort="
          (dir) =>
            fromContextMenu(() =>
              sortRange(dir, contextMenu.mode === 'colHeader' ? contextMenu.targetCol : null),
            )
        "
        @sort-range="
          fromContextMenu(() =>
            openSortDialog(contextMenu.mode === 'colHeader' ? contextMenu.targetCol : null),
          )
        "
        @validation="fromContextMenu(openValidationDialog)"
        @cond-format="fromContextMenu(() => openCfDialog(null))"
        @protect="protectSelection()"
        @unprotect="unprotectSelection()"
        @split-text="doSplitTextToColumns()"
        @pivot="openPivotDialog()"
        @chart="openChartDialog()"
        @slicer="insertSlicer()"
        @link="fromContextMenu(openHyperlinkDialog)"
      />

      <PivotDialog
        v-model="pivotDialogOpen"
        :read-range="_readSourceRange"
        :sheet-names="sheetNames"
        :current-sheet="currentSheet"
        :initial-range="pivotInitialRange"
        :pivot-id="pivotEditId"
        :existing-config="pivotEditConfig"
        @confirm="onPivotConfirm"
        @after-leave="_refocusGridAfterDialog"
      />

      <ChartDialog
        v-model="chartDialogOpen"
        :read-range="_readChartDialogRange"
        :used-extent="_usedExtent"
        :current-sheet="currentSheet"
        :initial-range="chartInitialRange"
        :chart-id="chartEditId"
        :existing-config="chartEditConfig"
        @confirm="onChartConfirm"
        @after-leave="_refocusGridAfterDialog"
      />

      <NamedRangesDialog
        v-model="namedRangesDialogOpen"
        :named-ranges="namedRanges"
        :sheet-names="sheetNames"
        :current-sheet="currentSheet"
        @changed="_onNamedRangesChanged"
        @after-leave="_refocusGridAfterDialog"
      />

      <AISettingsDialog
        v-model="aiSettingsOpen"
        @saved="onAiSettingsSaved"
        @after-leave="_refocusGridAfterDialog"
      />

      <FindReplace
        v-if="showFindReplace"
        ref="findReplaceRef"
        :sheet="currentSheet"
        :find="_findCells"
        :read="_readIds"
        :write="(before, after, sn) => phone || _replaceCells(before, after, sn)"
        :can-replace="writable"
        :is-protected="(id) => _cellSilentlyProtected(id)"
        :refused="collab.refused.value"
        @close="closeFindReplace"
        @navigate-to="onNavigateTo"
      />

      <AskBar
        v-if="askOpen"
        :busy="askBusy"
        :selection-label="askSelectionLabel"
        :error="askError"
        :answer="askAnswer"
        :pending="aiPending"
        @submit="onAskSubmit"
        @keep="onAskKeep"
        @undo="onAskUndo"
        @close="closeAskBar"
      />

      <SortDialog ref="sortDialogRef" @apply="applySort" @after-leave="_refocusGridAfterDialog" />

      <ImportLocationDialog ref="importLocationRef" @after-leave="_refocusGridAfterDialog" />
      <HyperlinkDialog
        ref="hyperlinkDialogRef"
        :has-link="hasActiveHyperlink"
        @apply="confirmHyperlink"
        @remove="removeHyperlink"
        @after-leave="_refocusGridAfterDialog"
      />

      <ValidationDialog
        ref="validationDialogRef"
        @apply="_applyValidation"
        @remove="removeValidation"
        @after-leave="_refocusGridAfterDialog"
      />

      <Dialog
        v-model:open="showInsertManyDialog"
        :title="insertMany.kind === 'row' ? __('Insert rows') : __('Insert columns')"
        size="sm"
        @after-leave="_refocusGridAfterDialog"
      >
        <template #default>
          <DialogDescription class="sr-only">{{
            insertMany.kind === 'row'
              ? __('Choose how many rows to insert.')
              : __('Choose how many columns to insert.')
          }}</DialogDescription>
          <FormControl
            v-model.number="insertMany.count"
            type="number"
            :min="1"
            :max="1000"
            :label="insertMany.kind === 'row' ? __('Number of rows') : __('Number of columns')"
            @keydown.enter="confirmInsertMany"
          />
        </template>
        <template #actions>
          <div class="flex flex-row-reverse gap-2">
            <Button variant="solid" @click="confirmInsertMany">{{ __('Insert') }}</Button>
            <Button @click="showInsertManyDialog = false">{{ __('Cancel') }}</Button>
          </div>
        </template>
      </Dialog>

      <Dialog
        v-model:open="customFormatDialog.open"
        :title="__('Custom number format')"
        size="sm"
        @after-leave="_refocusGridAfterDialog"
      >
        <template #default>
          <DialogDescription class="sr-only">{{
            __('Type a number format code and check the preview.')
          }}</DialogDescription>
          <div class="flex flex-col gap-4">
            <FormControl
              v-model="customFormatDialog.pattern"
              :label="__('Format code')"
              placeholder="#,##0.00"
              @keydown.enter="confirmCustomFormat"
            />
            <div class="text-sm text-ink-gray-6">
              {{ __('Preview:') }}
              <span class="font-medium text-ink-gray-9">{{ customFormatPreview || '—' }}</span>
            </div>
            <div class="text-p-sm text-ink-gray-6">
              <code>0</code> {{ __('padded digit ·') }} <code>#</code> {{ __('optional digit ·') }}
              <code>,</code> {{ __('thousands ·') }} <code>.</code> {{ __('decimal ·') }}
              <code>%</code> {{ __('percent ·') }} <code>{{ __('"text"') }}</code>
              {{ __('literal. e.g.') }} <code>#,##0.00</code>, <code>0.0%</code>,
              <code>"$"#,##0</code>
            </div>
          </div>
        </template>
        <template #actions>
          <div class="flex flex-row-reverse gap-2">
            <Button variant="solid" @click="confirmCustomFormat">{{ __('Apply') }}</Button>
            <Button @click="customFormatDialog.open = false">{{ __('Cancel') }}</Button>
          </div>
        </template>
      </Dialog>

      <SlicerPanel
        v-for="sl in activeSlicers"
        :key="sl.id"
        :slicer="sl"
        @drag-start="(e) => phone || startSlicerDrag(sl, e)"
        @change-col="(col) => phone || changeSlicerColumn(sl, col)"
        @remove="phone || removeSlicer(sl)"
        @select-all="phone || selectAllSlicer(sl)"
        @clear="phone || clearSlicerValues(sl)"
        @toggle="(v) => phone || toggleSlicerValue(sl, v)"
      />

      <NotePopover
        v-if="commentPanel.open"
        :key="commentPanel.seq"
        v-model:draft="commentPanel.draft"
        :cell="commentPanel.cell"
        :thread="commentPanel.thread"
        :resolved="commentPanel.resolved"
        :user-id="userId"
        @reply="addCommentReply"
        @resolve="toggleResolveComment"
        @delete-reply="deleteCommentReply"
        @delete-all="deleteComment"
        @close="commentPanel.open = false"
      />

      <CellListMenu
        v-if="dropdownPanel.open"
        :key="dropdownPanel.seq"
        :x="dropdownPanel.x"
        :y="dropdownPanel.y"
        :width="dropdownPanel.w"
        :options="dropdownPanel.options"
        :rule="dropdownPanel.rule"
        :value="dropdownPanel.value"
        @pick="pickDropdownOption"
        @edit="editDropdownOptions"
        @close="dropdownPanel.open = false"
      />

      <ConditionalFormatDialog
        ref="cfDialogRef"
        :cond-format="condFormat"
        :current-sheet="currentSheet"
        :render-version="renderVersion"
        @before-change="history.push()"
        @changed="_onCfChanged"
        @after-leave="_refocusGridAfterDialog"
      />
    </template>

    <ShortcutsDialog v-model:open="showShortcutsHelp" @after-leave="_refocusGridAfterDialog" />
  </div>
</template>

<script setup>
import { createReusableTemplate } from '@vueuse/core'
import {
  Badge,
  Button,
  Dialog,
  Dropdown,
  FormControl,
  Spinner,
  TextInput,
  toast,
  Tooltip,
} from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'

import { useCurrentUser } from '@/boot/session'
import { colourStyle } from '@/platform/collab/colours'
import UsersBar from '@/platform/collab/UsersBar.vue'
import { isMacPlatform, ShortcutsDialog, useInteractionWithin } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import { DEFAULT_FONT_SIZE } from '../../canvas/constants'
import { createGrid } from '../../canvas/index'
import { lineModeOf } from '../../canvas/selection'
import { fromDayFirst, toDayFirst } from '../../core/date-order'
import { borderFrom, drawBorders } from '../../engine/borders.js'
import { createChartEngine } from '../../engine/charts.js'
import { createClipboard } from '../../engine/clipboard.js'
import { createCommentsEngine } from '../../engine/comments.js'
import { createCondFormatEngine } from '../../engine/cond-format.js'
import { fontSizeOps } from '../../engine/font-size.js'
import { createFormatsEngine } from '../../engine/formats.js'
import { detectHyperlink, isAutoLinkText } from '../../engine/links.js'
import { createMergeEngine } from '../../engine/merge.js'
import { createNamedRanges } from '../../engine/named-ranges.js'
import { createPivotEngine } from '../../engine/pivot.js'
import { createProtectionEngine } from '../../engine/protection.js'
import { deleteMap, insertMap, moveMap } from '../../engine/ref-remap.js'
import { linesToHide, selectedLines } from '../../engine/selected-lines.js'
import { createSheetValues } from '../../engine/sheet-values.js'
import { createSlicerEngine } from '../../engine/slicers.js'
import { createSortFilter } from '../../engine/sortFilter.js'
import { parseSparkline, sparkSpec } from '../../engine/sparkline.js'
import {
  clearTypedFormats,
  insertedLineCopy,
  insertedLineFormats,
} from '../../engine/typed-formats.js'
import { createValidationEngine, typedRule } from '../../engine/validation.js'
import { numFmtFromEngine } from '../../engine/xlsx-io.js'
import { closeImportNotes, hasImportChanges, readImportNotes } from '../../sync/editor/importNotes'
import { readImportPreview } from '../../sync/editor/importPreview'
import { changedCellMap } from '../../sync/editor/sheetSync'
import { isOnNewSync, readSheetBody } from '../../sync/versionKind'
import { cellId, colLabel, parseCellId } from '../../utils/cells.js'
import { ptToPx, pxToPt } from '../../utils/font-points.js'
import { FONT_FAMILY_STACK, ownFontName } from '../../utils/font-stacks.js'
import { applyNumberFmt, parseNumberFmt } from '../../utils/format-number.js'
import { AC_FUN_KEYS } from '../../utils/formula-ac.js'
import { autoCloseKey } from '../../utils/formula-autoclose.js'
import { nameBoxLabel, nameBoxOverflow, parseNameBox } from '../../utils/name-box.js'
import { getTextWrap } from '../../utils/text-wrap.js'
import AISettingsDialog from './AISettingsDialog.vue'
import AskBar from './AskBar.vue'
import { cellEditPlace } from './cellEditTools'
import CellListMenu from './CellListMenu.vue'
import ChartDialog from './ChartDialog.vue'
import ChartOverlay from './ChartOverlay.vue'
import ConditionalFormatDialog from './ConditionalFormatDialog.vue'
import { showFailure, unsavedReason, useFailureToasts } from './feedback'
import FilterPanel from './FilterPanel.vue'
import FindReplace from './FindReplace.vue'
import FollowFrame from './FollowFrame.vue'
import FollowPill from './FollowPill.vue'
import { formulaBarRows, isLineBreakKey, useFormulaBarExpanded } from './formulaBarText.js'
import HyperlinkDialog from './HyperlinkDialog.vue'
import ImportLocationDialog from './ImportLocationDialog.vue'
import LinkPreviewCard from './LinkPreviewCard.vue'
import { buildMenuBar, phoneMenuItems } from './menubar.config.js'
import { numberFormatMark } from './menuMarks'
import NamedRangesDialog from './NamedRangesDialog.vue'
import { createNoteDrafts } from './noteDrafts'
import NotePopover from './NotePopover.vue'
import NotesPanel from './NotesPanel.vue'
import { createOpeningEdits } from './openingEdits'
import PivotDialog from './PivotDialog.vue'
import SheetContextMenu from './SheetContextMenu.vue'
import SheetImportBanner from './SheetImportBanner.vue'
import SheetMenuBar from './SheetMenuBar.vue'
import SheetNotice from './SheetNotice.vue'
import SheetTabMenu from './SheetTabMenu.vue'
import SheetTabsBar from './SheetTabsBar.vue'
import SheetToolbar from './SheetToolbar.vue'
import SlicerPanel from './SlicerPanel.vue'
import SortDialog from './SortDialog.vue'
import SplitTextPopover from './SplitTextPopover.vue'
import {
  buildAlignOptions,
  buildBorderOptions,
  buildCurrencyOptions,
  buildFontFamilyOptions,
  buildNumberFormatOptions,
  buildTextWrapOptions,
  TEXT_WRAP_ICON,
} from './toolbar.config.js'
import { downloadUnmoved } from './unmovedExport'
import { useAiAssist } from './useAiAssist.js'
import { useChartIntegration } from './useChartIntegration.js'
import { useClipboard } from './useClipboard.js'
import { useCollabRoom } from './useCollabRoom'
import { focusReturner, useContextMenu } from './useContextMenu.js'
import { useEditOps } from './useEditOps.js'
import { useExportImport } from './useExportImport.js'
import { useFill } from './useFill.js'
import { useFollowPerson } from './useFollowPerson'
import { AC_FUNS, useFormulaAutocomplete } from './useFormulaAutocomplete.js'
import { useHiddenRows } from './useHiddenRows.js'
import { useImportPreview } from './useImportPreview'
import { useLinkCard } from './useLinkCard.js'
import { useMerge } from './useMerge.js'
import { useNotesPanel } from './useNotesPanel.js'
import { usePersistence } from './usePersistence.js'
import { usePhone } from './usePhone'
import { usePivotIntegration } from './usePivotIntegration.js'
import { useProtection } from './useProtection.js'
import { useRemoteCursorNames } from './useRemoteCursorNames'
import { useShareView } from './useShareView'
import { useSheetTabs } from './useSheetTabs.js'
import { useShortcuts } from './useShortcuts.js'
import { useSlicers } from './useSlicers.js'
import { useSmartFill } from './useSmartFill.js'
import { useSortFilter } from './useSortFilter.js'
import { useSplitText } from './useSplitText.js'
import { useToolbar } from './useToolbar.js'
import { useWorkbook } from './useWorkbook.js'
import ValidationDialog from './ValidationDialog.vue'

const props = defineProps({
  id: {
    type: String,
    default: '',
  },
  writable: {
    type: Boolean,
    default: true,
  },
  title: {
    type: String,
    default: null,
  },
  openComments: {
    type: Function,
    default: null,
  },
  requestContext: {
    type: Object,
    default: undefined,
  },
  collabSession: {
    type: Object,
    default: null,
  },
  version: {
    type: Uint8Array,
    default: null,
  },
  fileActions: {
    type: Object,
    default: () => ({ copy: [], document: [], remove: [] }),
  },
  followUser: {
    type: String,
    default: null,
  },
  focused: {
    type: Boolean,
    default: false,
  },
})
const emit = defineEmits(['close', 'notes-opened', 'open-versions', 'reopen', 'unfollow'])
const [DefineTopbarStatus, ReuseTopbarStatus] = createReusableTemplate()
const [DefineTopbarActions, ReuseTopbarActions] = createReusableTemplate()

const currentSheet = ref('Sheet1')
const isDayFirst = ref(false)
const dateOrder = () => (isDayFirst.value ? 'dmy' : 'mdy')
const {
  startEngine: _startEngine,
  stopEngine: _stopEngine,
  engineClient: _client,
  engineBytes: _engineBytes,
  command: _command,
  dispatch: _dispatch,
  setRoute: _setRoute,
  writeInputs: _writeInputs,
  typeInputs: _typeInputs,
  overwriteInputs: _overwriteInputs,
  syncDefinedNames: _syncDefinedNames,
  resyncDefinedNames: _resyncDefinedNames,
  inputAt: _inputAt,
  paintedInput: _paintedInput,
  readCells: _readCells,
  findCells: _findInputs,
  refreshShown: _refreshShown,
  readRect: _readRect,
  readInputs: _readInputs,
  readTyped: _readTyped,
  readEngineFormats: _readEngineFormats,
  readUsedFormats: _readUsedFormats,
  decimalFormats: _decimalFormats,
  readIds: _readIds,
  readInput: _readInput,
  readFormulas: _readFormulas,
  displayValue: _displayValue,
  isNumberAt: _isNumberAt,
  hasFinalValue: _hasFinalValue,
  hasTypedFormat: _hasTypedFormat,
  readTypedCells: _readTypedCells,
  refreshUsedCells: _refreshUsedCells,
  usedCellIds: _usedCellIds,
  usedCellKeys: _usedCellKeys,
  formulaCellKeys: _formulaCellKeys,
  changedDisplays: _changedDisplays,
  usedExtent: _usedExtent,
  readWholeSheet: _readWholeSheet,
  readUsedSheet: _readUsedSheet,
  sheetExtent: _sheetExtent,
  usedCells: _usedCells,
  readSourceRange: _readSourceRange,
  clearRect: _clearRect,
} = useWorkbook({
  currentSheet,
  namedRanges: () => namedRanges,
  getGrid: () => grid,
  sheetNames: () => sheetNames.value,
  syncNames: () => syncNames(),
  onVersion: () => _onEngineVersion(),
  onUsedExtent: (max) => {
    if (grid) _expandGridTo(max.maxCol, max.maxRow)
    if (!_fitOnNextCells) return
    _fitOnNextCells = false
    void _fitWrappedRows()
  },
  onUsedCells: () => void _fitChangedWrapped(),
  onWritten: (sheet, ids) =>
    _fitChangedCells(
      ids.flatMap((id) => {
        const p = parseCellId(id)
        return p ? [{ sheet, row: p.row, col: p.col }] : []
      }),
    ),
  onCrash: (reason) => _onEngineCrash(reason),
  onCellsShown: () => scheduleMenuMarks(),
  numberFormatOf: (id, sn) => formats.get(id, sn).numberFormat,
  setNumberFormat: (id, sn, numberFormat) => formats.set(id, { numberFormat }, sn),
  isDayFirst: () => isDayFirst.value,
})
const formats = createFormatsEngine()
const merge = createMergeEngine()
const sortFilter = createSortFilter(
  {
    read: (sn, rect, opts) => _readRect(sn, rect, opts),
    write: (sn, map) => _writeInputs(sn, map),
    sort: (request) => collab.server()?.sort(request) ?? false,
  },
  () => isDayFirst.value,
)
const slicers = createSlicerEngine()
const comments = createCommentsEngine()
const validation = createValidationEngine()
const protection = createProtectionEngine()
const hiddenGridlines = createSheetValues(reactive({}))
const tabColors = createSheetValues(reactive({}))
const condFormat = createCondFormatEngine({
  readStats: (sn, { r0, c0, r1, c1 }) =>
    _client()?.numberSpan({ sheet: sn, r1: r0 + 1, c1: c0 + 1, r2: r1 + 1, c2: c1 + 1 }) ?? null,
  onStats: () => grid?.scheduleRender(),
})
const clipboard = createClipboard({
  cells: {
    read: (sn, rect, opts) => _readRect(sn, rect, opts),
    write: (sn, map) => _writeInputs(sn, map),
    overwrite: (sn, map) => _overwriteInputs(sn, map),
    formulas: () => _readFormulas(),
    copy: (area) => collab.server()?.copy(area),
    copied: async () => (await collab.server()?.copied()) ?? null,
    move: (from, to) => collab.server()?.moveCells(from, to) ?? false,
  },
  getCurrentSheet: () => currentSheet.value,
  formats,
  condFormat,
  followMove: (move) => {
    for (const e of [namedRanges, charts, pivot]) e.followMove(move)
    _syncDefinedNames()
  },
  validation,
  protection,
  isDayFirst: () => isDayFirst.value,
  hasTypedFormat: (id, sn) => _hasTypedFormat(id, sn),
  readTypedFormats: (areas) => _readTypedCells(areas),
  getPivotAt: (sel, sn) => getPivotAt(sel, sn),
  createPivotFromPaste: (blob, anchorId, sn) => createPastedPivot(blob, anchorId, sn),
})
const pivot = createPivotEngine()
const charts = createChartEngine()
const _builtinFns = new Set(AC_FUN_KEYS)
const namedRanges = createNamedRanges({
  isBuiltinFunction: (n) => _builtinFns.has(n),
})

const namedRangesDialogOpen = ref(false)
function openNamedRangesDialog() {
  contextMenu.open = false
  namedRangesDialogOpen.value = true
}
function _onNamedRangesChanged() {
  _syncDefinedNames()
  history.push()
  isDirty.value = true
  _repopulateGrid()
}

const { runSmartFill: _runSmartFill } = useSmartFill({
  readInputs: (rect, sn) => _readInputs(rect, sn),
  writeInputs: (sn, map) => _writeInputs(sn, map),
  currentSheet,
  getGrid: () => grid,
  getHistory: () => history,
  getIsDirty: () => isDirty,
})
async function runSmartFill() {
  const result = await _runSmartFill()
  if (!result.ok) {
    const hints = {
      'single-column-only': 'Smart Fill works on a single column at a time.',
      'no-examples':
        'Fill in 1–2 example cells first, then select the range and choose Smart Fill from the menu.',
      'no-empty-cells': 'No empty cells in the selection to fill.',
      'no-source-columns': 'Smart Fill needs adjacent columns with source data.',
      'no-pattern': "Couldn't detect a pattern from your examples.",
      'no-fills': "Detected a pattern but couldn't apply it to any rows.",
    }
    saveError.value = hints[result.reason] || 'Smart Fill could not run.'
    setTimeout(() => {
      saveError.value = ''
    }, 3500)
  }
}

const collabState = ref(props.collabSession ? 'pending' : 'disabled')
const collabOn = computed(() => collabState.value === 'live')
const importNotes = ref(null)
const collab = useCollabRoom({
  session: props.collabSession,
  getStores: _glueStores,
  getSelection: () => {
    const sel = grid?.getSelection?.()
    return sel
      ? { sheet: currentSheet.value, r0: sel.r0, c0: sel.c0, r1: sel.r1, c1: sel.c1 }
      : null
  },
  onRemote: (change) => _onRemoteChange(change),
  onReopen: () => emit('reopen'),
  onStillPreparing: () => void _showPreview(),
  startEngine: _startEngineOn,
})
async function _startEngineOn(port) {
  await _startEngine(null, port)
  return _client()
}
function _glueStores() {
  return {
    formats,
    comments,
    validation,
    merge,
    protection,
    sortFilter,
    view: {
      snapshot: () => _sheetTabs.viewSnapshot(),
      restore: (snap) => _sheetTabs.viewRestore(_withLocalZoom(snap)),
    },
    hiddenGridlines,
    tabColors,
    condFormat,
    slicers,
    charts,
    pivot,
    namedRanges,
  }
}
function _withLocalZoom(snap) {
  const mine = _sheetTabs?.viewSnapshot() ?? {}
  const out = { ...snap }
  for (const [sheet, view] of Object.entries(out)) {
    const zoom = mine[sheet]?.zoom
    if (zoom != null) out[sheet] = { ...view, zoom }
  }
  return out
}
function _onRemoteChange(change) {
  const moved = change.cells ? collab.followSelection() : null
  const editing = grid?.isEditing?.()
  const draft = formulaValue.value
  if (moved) grid?.setSelection?.({ r0: moved.r0, c0: moved.c0, r1: moved.r1, c1: moved.c1 })
  if (editing) {
    const followed = collab.server()?.followTyping(draft) ?? draft
    if (followed === draft) formulaValue.value = draft
    else grid?.retype?.(followed)
  }
  if (change.stores.includes('namedRanges')) _syncDefinedNames()
  if (change.stores.length) {
    _syncViewMirrors()
    _applyHiddenRows()
    refreshActiveFormat()
    notesPanel.rev++
    grid?.scheduleRender?.()
  }
  if (change.changedCells) _fitChangedCells(change.changedCells)
  else if (change.stores.includes('view')) _fitWrappedRowsSoon()
  if (change.cells) _recomputeAllPivots()
}
async function _fitChangedWrapped() {
  const sheet = currentSheet.value
  const ids = formats.wrappedCells(sheet, _formulaCellKeys())
  const changed = await _changedDisplays(sheet, ids).catch((e) => {
    console.error('[sheets] reading changed wrapped cells failed', e)
    return []
  })
  if (changed.length) _fitChangedCells(changed)
}
function _fitChangedCells(cells) {
  const sheet = currentSheet.value
  const here = cells.filter((cell) => cell.sheet === sheet)
  if (here.length) void document.fonts?.ready.then(() => grid?.fitWrappedRows?.(here))
}
let _pivotRebuild = null
let _pivotRebuildAgain = false
async function _recomputeAllPivots() {
  if (_pivotRebuild) {
    _pivotRebuildAgain = true
    return
  }
  _pivotRebuild = (async () => {
    do {
      _pivotRebuildAgain = false
      try {
        for (const sn of [...sheetNames.value]) {
          if (!collabOn.value || _unmounted) return
          await recomputePivotsForSheet(sn)
        }
      } catch (e) {
        console.error('[sheets] pivot rebuild failed', e)
      }
    } while (_pivotRebuildAgain)
  })()
  await _pivotRebuild
  _pivotRebuild = null
}

const history = {
  push: () => void collab.commit(),
  pushOp: () => void collab.commit(),
  canUndo: () => collab.canUndo.value,
  canRedo: () => collab.canRedo.value,
}
function undo() {
  void _collabStep('undo')
}
function redo() {
  void _collabStep('redo')
}
async function _collabStep(which) {
  const releaseRefits = grid?.holdRefits?.()
  let result
  try {
    result = await collab[which]()
  } finally {
    releaseRefits?.(result?.done ? which : null)
  }
  syncFlags()
  if (!result?.done) return
  const sel = result.selection
  if (sel) {
    if (sel.sheet !== currentSheet.value && sheetNames.value.includes(sel.sheet))
      switchSheet(sel.sheet)
    const range = { r0: sel.r0, c0: sel.c0, r1: sel.r1, c1: sel.c1 }
    const mode = grid ? lineModeOf(range, grid.getTotalRows(), grid.getTotalCols()) : 'cell'
    grid?.setSelection?.({ ...range, mode })
  }
  _afterHistoryNavigate(grid?.getActiveCell?.() || 'A1')
}
watch([collab.canUndo, collab.canRedo], () => syncFlags())

function _followDateOrder() {
  const next = collab.isDayFirst.value
  if (!collab.isLive.value || next === isDayFirst.value) return
  if (grid?.isEditing?.() || _typedCell || splitText.open || filterPanel.open) return
  clipboard.reorderDates(isDayFirst.value ? fromDayFirst : toDayFirst)
  isDayFirst.value = next
  _refreshShown()
  _onEngineVersion()
}
watch(collab.isDayFirst, _followDateOrder)

const canvasRef = ref(null)
const gridWrapRef = ref(null)
const formulaInputRef = ref(null)
const csvInputRef = ref(null)
const xlsxInputRef = ref(null)
const importLocationRef = ref(null)
const activeCell = ref('A1')
const nameBox = ref('A1')
const nameBoxRef = ref(null)
const nameBoxTyped = ref(null)
const nameBoxText = computed(() => nameBoxTyped.value ?? nameBox.value)
const formulaValue = ref('')
const formulaBarFocused = ref(false)
const formulaBarExpanded = useFormulaBarExpanded({
  formulaInputRef,
  formulaValue,
  formulaBarFocused,
})
const formulaRows = computed(() =>
  formulaBarRows(formulaValue.value, formulaBarFocused.value, formulaBarExpanded.value),
)
const canUndo = ref(false)
const canRedo = ref(false)
const currentTitle = ref('Untitled Sheet')
const activeNumberFormat = ref('')

const editingHomeSheet = ref(null)
const editingHomeCell = ref(null)
let _typedCell = null
let _isTyping = false
function _setTypedCell(cell) {
  if (cell) collab.shareTyping()
  _typedCell = cell
  const isTyping = !!cell || !!grid?.isEditing?.()
  if (isTyping === _isTyping) return
  _isTyping = isTyping
  collab.server()?.startTyping(cell && _sheetCell(cell))
}
function _sheetCell({ sheet, cell }) {
  const at = parseCellId(merge.resolveId(cell, sheet))
  return at && { sheet, ...at }
}
const activeNumberFormatType = computed(() => parseNumberFmt(activeNumberFormat.value).type)
const showFindReplace = ref(false)
const findReplaceRef = ref(null)
function openFindReplace() {
  document.activeElement?.blur?.()
  showFindReplace.value = true
  const triggerFocus = () => findReplaceRef.value?.focusInput?.()
  nextTick(triggerFocus)
  setTimeout(triggerFocus, 0)
  setTimeout(triggerFocus, 50)
}
const showShortcutsHelp = ref(false)
const showInsertManyDialog = ref(false)
const insertMany = reactive({
  kind: 'row',
  count: 5,
  below: false,
})
const hasActiveHyperlink = computed(() => !!activeFormat.value?.hyperlink)
const showFormulas = ref(false)
const selectionStats = ref(null)
const isDirty = {
  get value() {
    return false
  },
  set value(next) {
    if (next) void collab.commit()
  },
}
const isPaintingFormat = ref(false)

const commentPanel = reactive({
  open: false,
  seq: 0,
  id: '',
  sheet: '',
  cell: { left: 0, top: 0, width: 0, height: 0 },
  thread: [],
  resolved: false,
  draft: '',
})

const dropdownPanel = reactive({
  open: false,
  seq: 0,
  id: '',
  options: [],
  rule: null,
  value: '',
  x: 0,
  y: 0,
  w: 120,
})
const borderColor = ref('')
const borderStyle = ref('thin')
const freezeRows = ref(0)
const freezeCols = ref(0)

const FONT_FAMILY_OPTIONS = [
  {
    label: 'Inter',
    value: 'inter',
  },
  {
    label: 'Serif',
    value: 'serif',
  },
  {
    label: 'Mono',
    value: 'mono',
  },
  {
    label: 'System',
    value: 'system',
  },
]

const NUMBER_FORMAT_GROUPS = [
  {
    group: 'General',
    options: [
      {
        label: 'General',
        value: '',
      },
      {
        label: 'Plain text',
        value: 'text',
      },
    ],
  },
  {
    group: 'Number',
    options: [
      {
        label: 'Decimal',
        value: 'number',
      },
      {
        label: 'Decimal — Indian (1,23,456)',
        value: 'number:in',
      },
      {
        label: 'Percent',
        value: 'percentage',
      },
    ],
  },
  {
    group: 'Currency',
    options: [
      {
        label: 'USD ($)',
        value: 'currency:USD:2',
      },
      {
        label: 'EUR (€)',
        value: 'currency:EUR:2',
      },
      {
        label: 'GBP (£)',
        value: 'currency:GBP:2',
      },
      {
        label: 'INR (₹)',
        value: 'currency:INR:2',
      },
      {
        label: 'JPY (¥)',
        value: 'currency:JPY:0',
      },
    ],
  },
  {
    group: 'Date',
    options: [
      {
        label: 'Auto (locale)',
        value: 'date',
      },
      {
        label: 'DD/MM/YYYY',
        value: 'date:dmy',
      },
      {
        label: 'MM/DD/YYYY',
        value: 'date:mdy',
      },
      {
        label: 'YYYY-MM-DD',
        value: 'date:ymd',
      },
      {
        label: '15 Jan 2025',
        value: 'date:long',
      },
      {
        label: 'Mon, 15 Jan 2025',
        value: 'date:full',
      },
    ],
  },
  {
    group: 'Time',
    options: [
      {
        label: '15:30',
        value: 'time:hm',
      },
      {
        label: '15:30:45',
        value: 'time:hms',
      },
      {
        label: '3:30 PM',
        value: 'time:hm12',
      },
      {
        label: '3:30:45 PM',
        value: 'time:hms12',
      },
    ],
  },
  {
    group: 'Date + Time',
    options: [
      {
        label: '15/01/2025, 3:30 PM',
        value: 'datetime:dmy_hm12',
      },
      {
        label: '15 Jan 2025, 3:30 PM',
        value: 'datetime:long_hm12',
      },
      {
        label: '2025-01-15, 15:30:00',
        value: 'datetime:ymd_hms',
      },
    ],
  },
]

const CURRENCY_QUICK_PICKS = [
  {
    label: 'USD ($)',
    code: 'USD',
    symbol: '$',
  },
  {
    label: 'EUR (€)',
    code: 'EUR',
    symbol: '€',
  },
  {
    label: 'GBP (£)',
    code: 'GBP',
    symbol: '£',
  },
  {
    label: 'INR (₹)',
    code: 'INR',
    symbol: '₹',
  },
  {
    label: 'JPY (¥)',
    code: 'JPY',
    symbol: '¥',
  },
]

const {
  aiEnabled,
  askOpen,
  askBusy,
  askError,
  askAnswer,
  aiPending,
  askSelectionLabel,
  aiSettingsOpen,
  onAiSettingsSaved,
  openAskBar,
  closeAskBar,
  onAskSubmit,
  onAskKeep,
  onAskUndo,
} = useAiAssist({
  getGrid: () => grid,
  getDocName: () => props.id,
  currentSheet,
  history,
  isDirty,
  syncFlags,
  undo,
  refreshActiveFormat: () => refreshActiveFormat(),
  readRect: _readRect,
  readIds: _readIds,
  writeInputs: _writeInputs,
  cellSilentlyProtected: (id, sn) => _cellSilentlyProtected(id, sn),
  flashProtected: (sn) => _flashProtected(sn),
  refitRowsFor: _refitRowsFor,
  dateOrder,
})

function _refitRowsFor(sn, writes) {
  if (sn !== currentSheet.value) return null
  return grid?.refitRowsFor?.(writes) ?? null
}

function _typedFormats(axis, line, sn) {
  return insertedLineFormats(axis, line, sn, {
    readUsedFormats: _readUsedFormats,
    numberFormatOf: (id, sheet) => formats.get(id, sheet).numberFormat,
  })
}

function _clearEngineFormats(ids, sn) {
  return clearTypedFormats(ids, sn, {
    dispatch: _dispatch,
    command: _command,
    readInputs: async (sheet, rect) => (await _readRect(sheet, rect)).inputs,
  })
}
const hAlignIcon = computed(() => {
  if (activeFormat.value?.align === 'center') return 'lucide-align-center'
  if (activeFormat.value?.align === 'right') return 'lucide-align-right'
  return 'lucide-align-left'
})

const { user: userId, fullName: userFullName } = useCurrentUser()

const exporter = useExportImport({
  cells: {
    readSheet: _readWholeSheet,
    readUsedSheet: _readUsedSheet,
    write: _writeInputs,
    formulas: () => _readFormulas(),
    addSheet: (name) => _dispatch(_command('addSheet', { name })),
    extent: _sheetExtent,
    usedCells: _usedCells,
    read: _readRect,
    idle: () => (_client() ? _client().idle() : Promise.resolve()),
  },
  sheetNames: () => sheetNames.value,
  currentSheet,
  getCurrentTitle: () => currentTitle.value,
  getFormats: () => formats,
  getMerge: () => merge,
  getCondFormat: () => condFormat,
  getCharts: () => charts,
  getSheetStores: () => [comments, validation, protection, slicers],
  getHiddenGridlines: () => hiddenGridlines,
  getTabColors: () => tabColors,
  getViews: () => _sheetTabs?.viewSnapshot(),
  setViews: (views) => {
    _sheetTabs?.viewRestore(views)
    _fitWrappedRowsSoon()
  },
  repopulateGrid: _repopulateGrid,
  renameSheet: (from, to) => _renameSheet(from, to),
  syncNames: () => syncNames(),
  switchSheet: (n) => switchSheet(n),
  syncFlags,
  recordUndoStep: () => history.push(),
  isDirty,
  isDayFirst: () => isDayFirst.value,
  openAt: (at, active) => _openAt(at, active),
  holdSaves: (run) => collab.holdCommits(run),
  askLocation: (file) => importLocationRef.value?.ask(file) ?? Promise.resolve(null),
  deleteSheet: (name) => deleteSheetAndNames(name),
  reorderSheets: (names) => _sheetTabs.reorderSheets(names),
  clearLooks: (name) => _sheetTabs.clearLooks(name),
  dropNames: (name) => {
    namedRanges.dropSheet(name)
    _syncDefinedNames()
  },
  getActiveCell: () => parseCellId(grid?.getActiveCell?.() || 'A1'),
  flush: async () => {
    await flushSave()
    const reason = unsavedReason({
      saveState: saveState.value,
      banner: collab.banner.value,
      isKeptOnDevice: !!collab.status.value?.isKeptOnDevice,
    })
    if (reason) throw new Error(reason)
  },
})
const { importCSV, importXLSX } = exporter
function _isOldVersion() {
  if (!versionNotice.value) return false
  toast.warning(versionNotice.value)
  return true
}
async function exportCSV() {
  if (!_isOldVersion()) await exporter.exportCSV()
}
async function exportXLSX() {
  if (!_isOldVersion()) await exporter.exportXLSX()
}
async function print(kind) {
  if (!_isOldVersion()) await exporter.print(kind)
}

let grid = null
watch(activeCell, (id) => {
  const range = grid?.getSelection?.()
  nameBox.value = id.includes(':') || !range ? id : nameBoxLabel(range)
})
let ro = null
function syncFlags() {
  canUndo.value = history.canUndo()
  canRedo.value = history.canRedo()
}
function selectionIds() {
  if (!grid) return [activeCell.value]
  const { r0, c0, r1, c1 } = grid.getSelection()
  const ids = []
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) ids.push(colLabel(c) + (r + 1))
  return ids
}

let _statsRAF = null
let _statsToken = 0
function computeSelectionStats() {
  _statsToken++
  if (_statsRAF) cancelAnimationFrame(_statsRAF)
  const token = _statsToken
  _statsRAF = requestAnimationFrame(() => {
    _statsRAF = null
    _computeSelectionStatsAsync(token)
  })
}
async function _computeSelectionStatsAsync(token) {
  if (!grid) return
  const { r0, c0, r1, c1 } = grid.getSelection()
  if ((r1 - r0 + 1) * (c1 - c0 + 1) <= 1) {
    selectionStats.value = null
    return
  }
  const sn = currentSheet.value
  if (!_client()) return
  const { count, numCount, sum } = await _client().rangeStats({
    sheet: sn,
    r1: r0 + 1,
    c1: c0 + 1,
    r2: r1 + 1,
    c2: c1 + 1,
  })
  if (token !== _statsToken) return
  selectionStats.value =
    count === 0
      ? null
      : {
          count,
          sum: numCount > 0 ? sum : null,
          avg: numCount > 0 ? sum / numCount : null,
        }
}

async function adjustDecimals(delta) {
  const sh = currentSheet.value
  const active = parseCellId(activeCell.value)
  const sel =
    grid?.getSelection() ??
    (active && { r0: active.row, c0: active.col, r1: active.row, c1: active.col })
  if (!sel) return
  const next = await _decimalFormats(sel, sh, delta)
  if (!Object.keys(next).length) return
  _recordFormatOp(Object.keys(next), sh, () => {
    for (const [id, numberFormat] of Object.entries(next))
      formats.applyToRange([id], { numberFormat }, sh)
  })
  grid?.render?.()
  _syncNumberFormat(activeCell.value)
  syncFlags()
  isDirty.value = true
  recordAction?.('adjustDecimals', [delta])
}

const {
  formatOp,
  activeFormat,
  menuMarks,
  markedIds,
  scheduleMenuMarks,
  refreshActiveFormat,
  toggleFmt,
  setAlign,
  setValign,
  setColor,
  setFontFamily: setFontStack,
  clearFormatting,
  setNumberFormat,
  paintFormat,
  getLastAction,
  recordAction,
} = useToolbar({
  currentSheet,
  formats,
  getGrid: () => grid,
  history,
  selectionIds,
  isMergedAway: (id) => merge.isSlave(id, currentSheet.value),
  getScope: _selectionScope,
  syncFlags,
  markDirty: () => {
    isDirty.value = true
  },
  readEngineFormats: _readUsedFormats,
  clearEngineFormats: _clearEngineFormats,
  markNumberFormat: () => _markNumberFormat(),
})

function _selectionScope() {
  if (!grid) return null
  return {
    rect: grid.getSelection(),
    totalRows: grid.getTotalRows(),
    totalCols: grid.getTotalCols(),
  }
}

function toggleSortFilter() {
  showSortFilter.value = !showSortFilter.value
}
const alignDropdownOptions = computed(() =>
  buildAlignOptions({
    setAlign,
    setValign,
    align: menuMarks.value.align,
    valign: menuMarks.value.valign,
  }),
)
const borderDropdownOptions = computed(() =>
  buildBorderOptions({
    applyBorder,
    borderStyle: borderStyle.value,
    setBorderStyle: (style) => (borderStyle.value = style),
  }),
)

const FONT_FAMILY_NAMES = FONT_FAMILY_OPTIONS.map((o) => o.label)

const activeFontFamilyKey = computed(() => {
  const f = activeFormat.value?.fontFamily
  if (!f) return 'inter'
  for (const [k, v] of Object.entries(FONT_FAMILY_STACK)) if (v === f) return k
  return 'inter'
})
const activeOwnFont = computed(() => ownFontName(activeFormat.value?.fontFamily))
const activeFontFamilyLabel = computed(
  () =>
    activeOwnFont.value ||
    FONT_FAMILY_OPTIONS.find((o) => o.value === activeFontFamilyKey.value)?.label ||
    'Inter',
)
const fontFamilyDropdownOptions = computed(() =>
  buildFontFamilyOptions(FONT_FAMILY_OPTIONS, {
    label: activeFontFamilyLabel.value,
    own: activeOwnFont.value,
    marked: menuMarks.value.fontFamily !== null,
    setFontFamily,
  }),
)

const _FORMAT_LABELS = (() => {
  const m = new Map()
  for (const g of NUMBER_FORMAT_GROUPS) for (const it of g.options) m.set(it.value, it.label)
  return m
})()

const customFormatDialog = reactive({
  open: false,
  pattern: '',
})
function openCustomFormatDialog() {
  const cur = parseNumberFmt(activeNumberFormat.value)
  customFormatDialog.pattern = cur.type === 'custom' ? cur.pattern : '#,##0.00'
  customFormatDialog.open = true
}

const customFormatPreview = computed(() => {
  const p = customFormatDialog.pattern.trim()
  if (!p) return ''
  try {
    return applyNumberFmt(1234.567, 'custom:' + p)
  } catch {
    return ''
  }
})
function confirmCustomFormat() {
  const p = customFormatDialog.pattern.trim()
  if (p) onNumberFormatChange('custom:' + p)
  customFormatDialog.open = false
}
const numberFormatLabel = computed(() => {
  const cur = activeNumberFormat.value
  if (_FORMAT_LABELS.has(cur)) return _FORMAT_LABELS.get(cur)
  const { type, variant } = parseNumberFmt(cur)
  if (!type) return 'General'
  if (type === 'currency') return `Currency · ${variant || 'USD'}`
  if (type === 'date') return variant ? `Date · ${variant}` : 'Date'
  if (type === 'time') return variant ? `Time · ${variant}` : 'Time'
  if (type === 'datetime') return 'Date + Time'
  return type[0].toUpperCase() + type.slice(1)
})
const selectionNumberFormat = ref(null)
const _toggleNumberFormat = (value) =>
  onNumberFormatChange(activeNumberFormat.value === value ? '' : value)
const numberFormatDropdownOptions = computed(() =>
  buildNumberFormatOptions(NUMBER_FORMAT_GROUPS, {
    current: selectionNumberFormat.value,
    choose: _toggleNumberFormat,
    openCustom: openCustomFormatDialog,
  }),
)

const activeCurrencySymbol = computed(() => {
  const { type, variant } = parseNumberFmt(activeNumberFormat.value)
  if (type !== 'currency') return '$'
  const hit = CURRENCY_QUICK_PICKS.find((c) => c.code === (variant || 'USD'))
  return hit ? hit.symbol : '$'
})
const currencyDropdownOptions = computed(() =>
  buildCurrencyOptions(CURRENCY_QUICK_PICKS, {
    current: selectionNumberFormat.value,
    choose: _toggleNumberFormat,
  }),
)
function repeatLast() {
  const last = getLastAction()
  if (!last) return
  const handlers = {
    toggleFmt,
    setAlign,
    setValign,
    setColor,
    clearFormatting,
    adjustDecimals,
    adjustFontSize,
    setFontSize,
    setFontFamily,
    setNumberFormat: onNumberFormatChange,
    paintFormat,
    toggleWrap,
  }
  handlers[last.kind]?.(...last.args)
}

async function setTextWrap(mode) {
  formats.applyToRange(
    selectionIds(),
    {
      textWrap: mode,
    },
    currentSheet.value,
  )
  refreshActiveFormat()
  recordAction?.('setTextWrap', [mode])
  try {
    if (grid) {
      const { r0, r1 } = grid.getSelection()
      await grid.refitRows(r0, r1)
    }
  } finally {
    isDirty.value = true
  }
}

function toggleWrap() {
  setTextWrap(activeTextWrap.value === 'wrap' ? 'overflow' : 'wrap')
}
const activeTextWrap = computed(() => getTextWrap(activeFormat.value))
const textWrapIcon = computed(
  () => TEXT_WRAP_ICON[activeTextWrap.value] || 'lucide-corner-down-left',
)
const textWrapDropdownOptions = computed(() =>
  buildTextWrapOptions({ setTextWrap, wrap: menuMarks.value.wrap }),
)

function _atActiveCell(action, skipMode = null) {
  return () => {
    if (skipMode && grid?.getSelection()?.mode === skipMode) return
    const p = parseCellId(grid?.getActiveCell() ?? '')
    if (!p) return
    contextMenu.targetRow = p.row
    contextMenu.targetCol = p.col
    action()
  }
}
function _clearContents() {
  const canvas = canvasRef.value
  if (!canvas) return
  canvas.focus()
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
}
const menuBar = computed(() =>
  buildMenuBar({
    mayEdit: props.writable,
    readOnly: viewOnly.value,
    holdEdit: isOpening.value ? whileOpening : null,
    canArrange: collab.canArrange.value,
    file: props.fileActions,
    importCSV: () => csvInputRef.value?.click(),
    importXLSX: () => xlsxInputRef.value?.click(),
    downloadCSV: () => exportCSV(),
    downloadXLSX: () => exportXLSX(),
    print: (kind) => print(kind),
    isDayFirst: collab.isDayFirst.value,
    setDayFirst: collab.isLive.value ? collab.setDayFirst : null,
    openAiSettings: window.frappe?.boot?.ai_assist_can_configure
      ? () => {
          aiSettingsOpen.value = true
        }
      : null,
    undo,
    redo,
    canUndo: canUndo.value,
    canRedo: canRedo.value,
    openFindReplace,
    pasteSpecial: doPasteSpecial,
    canPaste: clipboardHas.value,
    clearContents: _clearContents,
    deleteRows: _atActiveCell(doDeleteRow, 'col'),
    deleteCols: _atActiveCell(doDeleteCol, 'row'),
    moveColLeft: _atActiveCell(doMoveColLeft, 'row'),
    moveColRight: _atActiveCell(doMoveColRight, 'row'),
    zoomIn: () => zoomBy(+0.1),
    zoomOut: () => zoomBy(-0.1),
    resetZoom,
    freezeRows: _atActiveCell(doFreezeRow),
    freezeCols: _atActiveCell(doFreezeCol),
    unfreezeRows: doUnfreezeRows,
    unfreezeCols: doUnfreezeCols,
    frozenRows: freezeRows.value,
    frozenCols: freezeCols.value,
    hideRows: _atActiveCell(doHideRows),
    hideCols: _atActiveCell(doHideCols),
    hasHiddenRows: manualHiddenRows.size > 0,
    hasHiddenCols: manualHiddenCols.size > 0,
    unhideAllRows: doUnhideAllRows,
    unhideAllCols: doUnhideAllCols,
    showFormulas: showFormulas.value,
    toggleShowFormulas,
    gridlinesHidden: !!hiddenGridlines.get(currentSheet.value),
    toggleGridlines,
    notesCount: allNotes.value.length,
    toggleNotes: toggleNotesPanel,
    openShortcuts: () => {
      showShortcutsHelp.value = true
    },
    insertRowAbove: _atActiveCell(() => doInsertRow(false)),
    insertRowBelow: _atActiveCell(() => doInsertRow(true)),
    insertRows: _atActiveCell(() => openInsertMany('row', false)),
    insertColLeft: _atActiveCell(() => doInsertCol(false)),
    insertColRight: _atActiveCell(() => doInsertCol(true)),
    insertCols: _atActiveCell(() => openInsertMany('col', false)),
    insertChart: () => openChartDialog(),
    insertPivot: () => openPivotDialog(),
    insertSlicer: () => insertSlicer(),
    insertLink: () => openHyperlinkDialog(),
    insertCheckbox: () =>
      validationDialogRef.value?.open({ type: 'checkbox' }, _selectionHasRule()),
    insertDropdown: () => validationDialogRef.value?.open({ type: 'list' }, _selectionHasRule()),
    insertNote: () => openCommentPanel(),
    numberFormatOptions: numberFormatDropdownOptions.value,
    currencyOptions: currencyDropdownOptions.value,
    numberFormat: toggleNumberFmt,
    adjustDecimals,
    toggleFormat: toggleFmt,
    fontFamilyOptions: fontFamilyDropdownOptions.value,
    alignOptions: alignDropdownOptions.value,
    wrapOptions: textWrapDropdownOptions.value,
    toggleMerge,
    borderOptions: borderDropdownOptions.value,
    autoFitRows: _atActiveCell(doAutoFitRow),
    autoFitCols: _atActiveCell(doAutoFitCol),
    openConditionalFormat: () => openCfDialog(null),
    toggleFormatPainter,
    clearFormatting,
    sortColumn: () => openQuickFilterForActive(),
    sortRange: () => openSortDialog(),
    filterOn: showSortFilter.value,
    toggleFilter: toggleSortFilter,
    openValidation: () => openValidationDialog(),
    openNamedRanges: () => openNamedRangesDialog(),
    splitText: () => doSplitTextToColumns(),
    smartFill: () => runSmartFill(),
    protectRange: () => protectSelection(),
    unprotectRange: () => unprotectSelection(),
    askAi: aiEnabled.value ? () => openAskBar() : null,
  }),
)

let _sheetTabs = null
const saveError = ref('')
const { loadError, legacyCurrent, importedFrom, loadSheet, loadBody, workbookJson } =
  usePersistence({
    engine: {
      start: _startEngine,
      toBytes: _engineBytes,
      client: _client,
      syncDefinedNames: _syncDefinedNames,
    },
    formats,
    merge,
    comments,
    validation,
    protection,
    condFormat,
    sortFilter,
    slicers,
    pivot,
    charts,
    namedRanges,
    getViewState: () => _sheetTabs?.viewSnapshot?.() ?? grid?.viewSnapshot?.(),
    applyViewState: (s) => {
      if (_sheetTabs?.viewRestore) _sheetTabs.viewRestore(s)
      else grid?.viewRestore?.(s)
      _fitWrappedRowsSoon()
    },
    currentTitle,
    requestContext: props.requestContext,
    isDayFirst: () => isDayFirst.value,
  })
useFailureToasts(() => !!loadError.value)

const phone = usePhone()
const phoneMenu = computed(() => (phone.value ? phoneMenuItems(menuBar.value) : []))
const isInitialLoad = ref(true)
const readOnly = computed(
  () => !props.writable || !collabOn.value || collab.editingState.value !== 'editing',
)
const isOpening = computed(
  () =>
    props.writable &&
    isInitialLoad.value &&
    collabState.value === 'pending' &&
    collab.editingState.value === 'editing',
)
const viewOnly = computed(() => readOnly.value && !isOpening.value)
const openingEdits = createOpeningEdits({
  isOpening: () => isOpening.value,
  mayEdit: () => !readOnly.value,
  onDropped: () => toast.warning(__("Changes made while the sheet was opening weren't saved")),
  remember: () => {
    const range = grid?.getSelection?.()
    return () => range && grid?.setSelection?.(range)
  },
})
const whileOpening = openingEdits.hold
function whenOpen(run, ...args) {
  return whileOpening(run)(...args)
}
const heldTools = {
  toggleNumberFmt: whileOpening((...a) => toggleNumberFmt(...a)),
  adjustDecimals: whileOpening((...a) => adjustDecimals(...a)),
  adjustFontSize: whileOpening((...a) => adjustFontSize(...a)),
  setFontSize: whileOpening((...a) => setFontSize(...a)),
  toggleFmt: whileOpening((...a) => toggleFmt(...a)),
  setColor: whileOpening((...a) => setColor(...a)),
  toggleMerge: whileOpening((...a) => toggleMerge(...a)),
  applyBorder: whileOpening((...a) => applyBorder(...a)),
  clearFormatting: whileOpening((...a) => clearFormatting(...a)),
  addSheet: whileOpening(() => addSheet()),
}
function renameSheetSoon(oldName, newName) {
  if (!isOpening.value) return renameSheetInPlace(oldName, newName)
  whenOpen(renameSheetInPlace, oldName, newName)
  return true
}
const saveState = computed(() => collab.saveState.value ?? 'clean')
watch(
  () => props.title,
  (title) => {
    if (title != null) currentTitle.value = title
  },
  {
    immediate: true,
  },
)
_sheetTabs = useSheetTabs({
  names: () => _client()?.sheets ?? [currentSheet.value],
  run: (type, payload) => _dispatch(_command(type, payload)),
  currentSheet,
  formats,
  extras: [
    merge,
    comments,
    validation,
    protection,
    condFormat,
    sortFilter,
    slicers,
    charts,
    pivot,
    hiddenGridlines,
    tabColors,
  ],
  getGrid: () => grid,
  activeCell,
  showInput: (id) => _showInputInFormulaBar(id),
  refreshActiveFormat,
  onSwitch: () => {
    filterPanel.open = false
    _repopulateGrid()
    grid?.setMarchingAnts(null)
    _applyHiddenRows()
    _syncViewMirrors()
    _fitWrappedRowsSoon()
    _showSavedTopLeft()
  },
  isLoading: () => isInitialLoad.value,
  shareCursor: () => _shareCursor(grid?.getActiveCell()),
  returnTo: (name) => returnPivotTabFor(name),
  settled: () => (_client() ? _client().idle() : Promise.resolve()),
})
const {
  sheetNames,
  switchSheet,
  addSheet: _addSheet,
  renameSheet: _renameSheet,
  duplicateSheet: _duplicateSheet,
  deleteSheet: _deleteSheet,
  reorderSheets,
  syncNames,
} = _sheetTabs

const { acItems, acIdx, acUp, acVisible, updateAc, commitAc, closeAc } = useFormulaAutocomplete({
  formulaInputRef,
  formulaValue,
  sheetNames,
})

const {
  contextMenu,
  tabMenu,
  openCanvasContextMenu: onCanvasContextMenu,
  openContextMenuAtActiveCell,
  openTabMenu,
  openTabMenuAt,
} = useContextMenu({
  getGrid: () => grid,
  refocusGrid: () => _refocusGridAfterDialog(),
})

function _onCanvasContextMenu(e) {
  if (readOnly.value) return
  onCanvasContextMenu(e)
}

function _openContextMenuAtCell() {
  if (readOnly.value) return
  openContextMenuAtActiveCell(canvasRef.value)
}

function _canOpenTabMenu(name) {
  return !readOnly.value || !!peersBySubSheet.value.get(name)?.length
}

function _onTabMenu(e, name) {
  if (!_canOpenTabMenu(name)) return
  openTabMenu(e, name)
}

const menuBarRef = ref(null)

function _openTabMenuByKey(tabCell) {
  const cells = [...(tabsBarRef.value?.$el?.querySelectorAll?.('[data-sheet-tab]') ?? [])]
  const cell = tabCell ?? cells.find((el) => el.dataset.sheetTab === currentSheet.value)
  const name = cell?.dataset.sheetTab
  if (!cell || !name || !_canOpenTabMenu(name)) return
  openTabMenuAt(cell.querySelector('[role="tab"]') ?? cell, name, _focusReturner())
}

function _focusReturner() {
  const focused = document.activeElement
  const inGrid = !focused || focused === document.body || gridWrapRef.value?.contains(focused)
  return focusReturner(inGrid ? null : focused, _refocusGridIfIdle)
}

function goToPeerFromTabMenu(user) {
  tabMenu.open = false
  following.follow(user)
}

const renderVersion = ref(0)

const {
  pivotDialogOpen,
  pivotInitialRange,
  pivotEditId,
  pivotEditConfig,
  pivotBuilding,
  activePivotConfig,
  pivotFabStyle,
  pivotHighlightStyle,
  pivotBannerMenuOptions,
  isPivotSheet,
  openPivotDialog,
  onPivotConfirm,
  recomputePivotsForSheet,
  drillDownAt,
  getPivotAt,
  createPastedPivot,
  returnTabFor: returnPivotTabFor,
} = usePivotIntegration({
  pivot,
  showPivot: collab.showPivot,
  cells: {
    readRange: _readSourceRange,
    readSheet: _readWholeSheet,
    write: _writeInputs,
    clear: _clearRect,
    addSheet: (name) => _dispatch(_command('addSheet', { name })),
    idle: () => (_client() ? _client().idle() : Promise.resolve()),
  },
  sheetNames: () => sheetNames.value,
  formats,
  currentSheet,
  activeCell,
  renderVersion,
  getGrid: () => grid,
  contextMenu,
  switchSheet,
  syncNames,
  history,
  isDirty,
  repopulateGrid: _repopulateGrid,
})

const {
  chartDialogOpen,
  chartInitialRange,
  chartEditId,
  chartEditConfig,
  charts: chartList,
  selectedChartId,
  chartDataVersion,
  matrixVersion: chartMatrixVersion,
  openInsert: openChartDialog,
  openEdit: openChartEdit,
  onChartConfirm,
  onChartDelete,
  onChartMove,
  onChartResize,
  onChartRefresh,
  selectChart,
  getSource: getChartSource,
} = useChartIntegration({
  chart: charts,
  readRange: (sn, rect) => _readRect(sn, rect, { numFmts: true }),
  currentSheet,
  contextMenu,
  history,
  isDirty,
  getGrid: () => grid,
  usedCellIds: () => _usedCellIds(),
})
const _readChartDialogRange = (sn, rect) => _readRect(sn, rect, { numFmts: true })

const presentUsers = collab.users
const peopleHere = computed(() =>
  presentUsers.value.map((u) => ({
    id: u.user,
    name: u.full_name,
    colour: u.colour,
    idleSince: u.idleSince,
  })),
)
const remoteCursors = collab.cursors
function broadcastCursor(row, col, subSheet, range) {
  const r = range ?? { r0: row, c0: col, r1: row, c1: col }
  collab.shareSelection({ sheet: subSheet, ...r })
}
function _shareCursor(id) {
  const p = parseCellId(id)
  if (!p) return
  const sel = grid?.getSelection?.()
  const range = sel ? { r0: sel.r0, c0: sel.c0, r1: sel.r1, c1: sel.c1 } : null
  broadcastCursor(p.row, p.col, currentSheet.value, range)
}

const {
  splitText,
  doSplitTextToColumns,
  onSplitChoose,
  onSplitApply,
  onSplitCancel,
  revertSplitPreview: _revertSplitPreview,
  closeSplit: _closeSplit,
} = useSplitText({
  readTyped: _readTyped,
  writeInputs: (sn, map) => _writeInputs(sn, map),
  getGrid: () => grid,
  getGridWrap: () => gridWrapRef.value,
  contextMenu,
  currentSheet,
  pushEditOp: (sn, before, after, summary, extra) => _pushEditOp(sn, before, after, summary, extra),
  blockProtected: (rect, sn) => _rectBlocked(rect, sn),
})

function addSheet() {
  const name = _addSheet()
  history.pushOp({
    opType: 'sheet_add',
    subSheet: name,
    name,
  })
  isDirty.value = true
}

function _isEditingFormulaInBar() {
  return (
    document.activeElement === formulaInputRef.value &&
    typeof formulaValue.value === 'string' &&
    formulaValue.value.startsWith('=')
  )
}
function _isEditingFormulaInCell() {
  return grid?.isEditingFormula?.() ?? false
}
function _isEditingFormula() {
  return _isEditingFormulaInBar() || _isEditingFormulaInCell()
}
function _switchSheetBy(step) {
  const names = sheetNames.value
  const next = names[names.indexOf(currentSheet.value) + step]
  if (next) onTabClick(next)
}
function onTabMousedown(e, _name) {
  if (_isEditingFormula()) e.preventDefault()
}
function onTabClick(name, e) {
  if (_isEditingFormula()) {
    if (!editingHomeSheet.value) {
      editingHomeSheet.value = currentSheet.value
      editingHomeCell.value = activeCell.value
    }
    switchSheet(name, {
      preserveEdit: true,
    })
    nextTick(() => {
      if (_isEditingFormulaInCell()) return
      formulaInputRef.value?.focus()
    })
  } else if (e?.detail === 0) {
    switchSheet(name)
  } else {
    document.activeElement?.blur?.()
    switchSheet(name)
    if (!phone.value) canvasRef.value?.focus()
  }
}

const sheetRoot = ref(null)
const following = useFollowPerson({
  users: presentUsers,
  sheetNames,
  currentSheet,
  switchSheet,
  getGrid: () => grid,
  area: () => gridWrapRef.value,
  keeps: '[data-follow-picker], [data-peer-pick], .sn-tab-peer-dot, [data-following]',
  shareFollowing: collab.shareFollowing,
  within: () => (props.focused ? sheetRoot.value : null),
})
const followedPerson = following.person
const askedToFollow = computed(() =>
  props.followUser && presentUsers.value.some((u) => u.user === props.followUser)
    ? props.followUser
    : null,
)
watch(
  askedToFollow,
  (user, was) => {
    if (user) {
      if (following.followed.value !== user) following.follow(user)
    } else if (following.followed.value === was) following.stop()
  },
  { immediate: true },
)
watch(following.followed, (user) => {
  if (props.followUser && user !== props.followUser) emit('unfollow')
})
useShareView({
  followers: collab.followers,
  currentSheet,
  getGrid: () => grid,
  shareView: collab.shareView,
})

const tabDragName = ref(null)
const tabDragOver = ref(null)

function onTabDragStart(e, name) {
  if (readOnly.value) return
  tabDragName.value = name
  e.dataTransfer.effectAllowed = 'move'
  try {
    e.dataTransfer.setData('text/plain', name)
  } catch (_) {}
}
function onTabDragOver(e, name) {
  if (readOnly.value) return
  if (!tabDragName.value || tabDragName.value === name) return
  e.dataTransfer.dropEffect = 'move'
  tabDragOver.value = name
}
function onTabDrop(e, target) {
  if (readOnly.value) return
  const src = tabDragName.value
  if (!src || src === target) {
    tabDragOver.value = null
    return
  }
  const next = sheetNames.value.filter((n) => n !== src)
  const idx = next.indexOf(target)
  next.splice(idx, 0, src)
  reorderSheets(next)
  tabDragOver.value = null
  tabDragName.value = null
  history.push()
  isDirty.value = true
}
function onTabDragEnd() {
  tabDragName.value = null
  tabDragOver.value = null
}

const addRowsCount = ref(1000)

const showAddRows = computed(() => {
  renderVersion.value
  return grid?.isNearBottom?.(10) ?? false
})
function doAddMoreRows() {
  const n = Math.max(1, Math.min(10000, parseInt(addRowsCount.value, 10) || 1000))
  grid?.expandRows(n)
  history.push()
  isDirty.value = true
}

const sortDialogRef = ref(null)
const {
  filterPanel,
  showSortFilter,
  filterConfig,
  visibleFilterCols,
  filterPanelStyle,
  detectContiguousBlock: _detectContiguousBlock,
  openFilterPanel,
  openQuickFilterForActive,
  applyFilter,
  clearFilterCol,
  doSort,
  sortRange,
  openSortDialog,
  applySort,
} = useSortFilter({
  sortDialog: () => sortDialogRef.value,
  sheetExtent: _sheetExtent,
  sortFilter,
  currentSheet,
  activeCell,
  renderVersion,
  gridWrapRef,
  history,
  getGrid: () => grid,
  readRect: _readRect,
  rectBlocked: (rect, sn) => _rectBlocked(rect, sn),
  pushEditOp: (sn, before, after, summary, extra) => _pushEditOp(sn, before, after, summary, extra),
  repopulateGrid: () => _repopulateGrid(),
  applyHiddenRows: () => _applyHiddenRows(),
  markDirty: () => {
    isDirty.value = true
  },
  formats,
  captureFormatsRange: _captureFormatsRange,
})

const peersBySubSheet = computed(() => {
  const out = new Map()
  for (const u of presentUsers.value) {
    if (!u.sub_sheet) continue
    if (!out.has(u.sub_sheet)) out.set(u.sub_sheet, [])
    out.get(u.sub_sheet).push(u)
  }
  return out
})

const _lastRemoteRC = new Map()

const visibleRemoteCursors = computed(() => {
  renderVersion.value
  if (!grid) return []
  for (const user of _lastRemoteRC.keys()) {
    if (!remoteCursors.value.has(user)) _lastRemoteRC.delete(user)
  }
  return [...remoteCursors.value.entries()].flatMap(([user, cursor]) => {
    if (cursor.subSheet !== currentSheet.value) return []
    const r = cursor.range || {
      r0: cursor.row,
      c0: cursor.col,
      r1: cursor.row,
      c1: cursor.col,
    }
    const tl = grid.getCellRect?.(r.r0, r.c0)
    const br = grid.getCellRect?.(r.r1, r.c1)
    if (!tl || !br) return []
    const width = br.x + br.width - tl.x
    const height = br.y + br.height - tl.y
    const stamp = `${cursor.row}:${cursor.col}:${cursor.subSheet}`
    const prev = _lastRemoteRC.get(user)
    const justMoved = prev !== undefined && prev !== stamp
    _lastRemoteRC.set(user, stamp)
    return [
      {
        user,
        label: cursor.label,
        labelPeers: cursor.labelPeers,
        x: tl.x,
        y: tl.y,
        justMoved,
        style: {
          left: tl.x + 'px',
          top: tl.y + 'px',
          width: width + 'px',
          height: height + 'px',
          ...colourStyle(cursor.colour),
        },
      },
    ]
  })
})

const remoteCursorNames = useRemoteCursorNames(remoteCursors, visibleRemoteCursors)

function _setupGridInstance() {
  grid = createGrid(canvasRef.value, {
    cells: {
      getStyle: (id) => formats.get(id, currentSheet.value),
      getDisplay: _cellDisplay,
      getEditValue: (id) => _inputAt(id) ?? (id === activeCell.value ? formulaValue.value : ''),
      getCellIds: () => _usedCellIds(),
      getUsedKeys: () => _usedCellKeys(),
      readDisplays: _readDisplays,
      isNumber: (id) => (showFormulas.value ? undefined : _isNumberAt(id)),
      hasFinalValue: (id) => _hasFinalValue(id),
      getMergeInfo: (id) => merge.getMasterInfo(id, currentSheet.value),
      isSlave: (id) => merge.isSlave(id, currentSheet.value),
      getMasterId: (id) => merge.getMasterId(id, currentSheet.value),
      getComment: (id) => comments.hasOpenComment(id, currentSheet.value),
      getValidation: (id) => validation.shown(id, currentSheet.value, dateOrder()),
      getCondFormat: (id, val) =>
        condFormat.getFormatOverride(id, val, currentSheet.value, (cid) => _displayValue(cid)),
      getSparkline: (id) => (showFormulas.value ? null : _sparklineAt(id)),
      getRightInset: (id) => {
        const range = sortFilter.getRange(currentSheet.value)
        if (!range) return 0
        const p = parseCellId(id)
        if (!p) return 0
        return p.row === range.r0 && p.col >= range.c0 && p.col <= range.c1 ? 19 : 0
      },
      isCellEditable: (r, c) => !protection.isProtected(r, c, currentSheet.value),
      hidesGridlines: () => !!hiddenGridlines.get(currentSheet.value),
    },
    host: {
      onSelect(id) {
        activeCell.value = id
        const range = grid?.getSelection?.()
        nameBox.value = id.includes(':') || !range ? id : nameBoxLabel(range)
        _setTypedCell(null)
        _showInputInFormulaBar(id)
        refreshActiveFormat()
        _syncNumberFormat(id)
        computeSelectionStats()
        _paintTargetPicked = true
        _shareCursor(id)
      },
      onCommit: whileOpening(function (id, value, isTypedOver) {
        const homeSheet = editingHomeSheet.value
        const writeSheet =
          homeSheet && homeSheet !== currentSheet.value ? homeSheet : currentSheet.value

        if (_cellBlocked(id, writeSheet)) {
          grid?.render?.()
          editingHomeSheet.value = null
          editingHomeCell.value = null
          _setTypedCell(null)
          syncFlags()
          return
        }

        const trimmed = String(value ?? '').trim()
        if (trimmed !== '') {
          const v = validation.validate(id, value, writeSheet, dateOrder())
          if (!v.valid && v.severity !== 'warn') {
            toast.error(
              v.message
                ? __("This value isn't allowed. {0}", [v.message])
                : __("This value isn't allowed"),
            )
            grid?.render?.()
            editingHomeSheet.value = null
            editingHomeCell.value = null
            _setTypedCell(null)
            syncFlags()
            return
          }
          if (!v.valid && v.severity === 'warn') {
            const msg = v.message || 'Value flagged by data validation rule'
            saveError.value = msg
            setTimeout(() => {
              if (saveError.value === msg) saveError.value = ''
            }, 3500)
          }
        }
        const before = _inputAt(id, writeSheet) ?? ''
        _typeInputs(writeSheet, { [id]: value }, isTypedOver)
        if (writeSheet === currentSheet.value && id === activeCell.value) formulaValue.value = value
        if (writeSheet !== currentSheet.value) {
          switchSheet(writeSheet, {
            preserveEdit: true,
          })
        }
        if (before !== value || isTypedOver) {
          const op = {
            opType: 'edit',
            subSheet: writeSheet,
            cellRefs: [id],
            before: {
              [id]: before,
            },
            after: {
              [id]: value,
            },
          }
          const rowH = _refitRowsFor(writeSheet, { [id]: value })
          if (rowH) {
            op.beforeRowH = rowH.before
            op.afterRowH = rowH.after
          }
          history.pushOp(op)
        }
        _maybeAutoLink(
          [
            {
              id,
              value,
              before,
            },
          ],
          writeSheet,
        )
        editingHomeSheet.value = null
        editingHomeCell.value = null
        _setTypedCell(null)
        syncFlags()
        isDirty.value = true
        recomputePivotsForSheet(writeSheet)
      }),
      onInput(id, value) {
        formulaValue.value = value
        _setTypedCell({
          sheet: currentSheet.value,
          cell: id,
        })
      },
      onCancel(id) {
        const homeSheet = editingHomeSheet.value
        if (homeSheet && homeSheet !== currentSheet.value) {
          switchSheet(homeSheet)
        }
        editingHomeSheet.value = null
        editingHomeCell.value = null
        _setTypedCell(null)
        _showInputInFormulaBar(id)
      },
      onHyperlinkClick(url) {
        window.open(url, '_blank', 'noopener,noreferrer')
      },
      onLinkHover: _onLinkHover,
      onDropdownClick(id, rule, pos) {
        openDropdown(id, rule, pos)
      },
      onCheckboxToggle: whileOpening((id) => toggleCheckbox(id)),
      onPivotDrill(r, c) {
        return drillDownAt(r, c)
      },
      getSheetNames() {
        return sheetNames.value
      },
      getCurrentSheet() {
        return currentSheet.value
      },
      getEditingHomeSheet() {
        return editingHomeSheet.value
      },
      onBlockedEdit: () => _flashProtected(currentSheet.value),
      cellEditPlace,
      onFill: whileOpening(function (src, total, { withModifier = false } = {}) {
        if (_fillDestBlocked(src, total)) return
        _fillFromHandle(src, total, withModifier).catch((e) =>
          showFailure(__("Couldn't fill the cells"), e),
        )
      }),
      onBatchCommit: whileOpening(function (cells) {
        if (_cellsBlocked(cells.map((c) => c.id))) return
        const { before, after, refs } = diffCells(cells, (id) => _inputAt(id) ?? '')
        _writeInputs(
          currentSheet.value,
          Object.fromEntries(cells.map(({ id, value }) => [id, value])),
        )
        const active = cells.find(({ id }) => id === activeCell.value)
        if (active) formulaValue.value = active.value
        if (refs.length) {
          const op = {
            opType: 'edit',
            subSheet: currentSheet.value,
            cellRefs: refs,
            before,
            after,
            summary: refs.length > 1 ? `Edited ${refs.length} cells` : '',
          }
          const rowH = _refitRowsFor(currentSheet.value, after)
          if (rowH) {
            op.beforeRowH = rowH.before
            op.afterRowH = rowH.after
          }
          history.pushOp(op)
        }
        _maybeAutoLink(
          cells.map(({ id, value }) => ({
            id,
            value,
            before: before[id] !== undefined ? before[id] : value,
          })),
          currentSheet.value,
        )
        syncFlags()
        isDirty.value = true
        recomputePivotsForSheet(currentSheet.value)
      }),
      onResizeEnd() {
        history.push()
        isDirty.value = true
      },
      onColMove: whileOpening((fromCol, toCol, count) => {
        if (readOnly.value) return
        doMoveCol(fromCol, toCol, count)
      }),
      onRowMove: whileOpening((fromRow, toRow, count) => {
        if (readOnly.value) return
        doMoveRow(fromRow, toRow, count)
      }),
      canEdit: () => !viewOnly.value,
      canResize: () => !readOnly.value,
    },
    lazyValues: true,
    onMac: isMacPlatform,
  })
  grid.onRender(() => {
    onLinkGridRender()
    _followDateOrder()
    renderVersion.value++
  })
}
function _pinGridWrapScroll() {
  const wrap = gridWrapRef.value
  if (!wrap) return
  if (wrap.scrollTop) wrap.scrollTop = 0
  if (wrap.scrollLeft) wrap.scrollLeft = 0
}
function _setupEventListeners() {
  canvasRef.value.addEventListener('contextmenu', _onCanvasContextMenu)
  canvasRef.value.addEventListener('keydown', onGridKey)
  ro = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect
    grid.resize(width, height)
  })
  ro.observe(gridWrapRef.value)
  gridWrapRef.value.addEventListener('scroll', _pinGridWrapScroll, {
    passive: true,
  })
  window.addEventListener('keydown', onSheetKey)
  document.addEventListener('paste', onDocPaste)
  document.addEventListener('copy', onDocCopy)
  document.addEventListener('cut', onDocCut)
  document.addEventListener('mousedown', _onDocMouseDown)
  window.addEventListener('focus', refocusIfIdle)
  document.addEventListener('visibilitychange', refocusIfIdle)
  window.addEventListener('beforeunload', _onBeforeUnload)
  document.addEventListener('visibilitychange', _saveWhenHidden)
}
const _lastTabKey = () => `sheets:last-tab:${props.id}`
function _lastTab() {
  try {
    return localStorage.getItem(_lastTabKey())
  } catch {
    return null
  }
}
let _rememberTab = false
watch(currentSheet, (sn) => {
  if (!_rememberTab || props.version || props.focused || props.followUser) return
  try {
    localStorage.setItem(_lastTabKey(), sn)
  } catch {}
})

async function _readImportNotes() {
  const notes = await readImportNotes(props.collabSession)
  importNotes.value = notes && hasImportChanges(notes) ? notes : null
  if (notes?.topLeft) _openAt(notes.topLeft, notes.activeCell)
}

let _savedTopLeft = {}
let _savedActive = {}
function _openAt(at, active) {
  _savedTopLeft = { ..._savedTopLeft, ...at }
  _savedActive = { ..._savedActive, ...active }
  _showSavedTopLeft()
}

function _showSavedTopLeft() {
  if (grid?.isEditing()) return
  const sheet = currentSheet.value
  const at = parseCellId(_savedTopLeft[sheet] || '')
  const active = parseCellId(_savedActive[sheet] || '')
  delete _savedTopLeft[sheet]
  delete _savedActive[sheet]
  if (at) grid?.openAt({ r: at.row, c: at.col }, active && { r: active.row, c: active.col })
}

function _closeImportNotes() {
  closeImportNotes(props.collabSession.nodeId)
  importNotes.value = null
}

const {
  show: _showPreview,
  isShown: isPreviewShown,
  keepTab: _keepPreviewTab,
} = useImportPreview({
  read: () => readImportPreview(props.collabSession),
  engine: () => _client(),
  isWaiting: () => collab.preparing.value,
  rename: (sheet, name) => _dispatch(_command('renameSheet', { sheet, name })),
  add: (name) => _dispatch(_command('addSheet', { name })),
  write: (sheet, cells) => _writeInputs(sheet, cells, { imported: true }),
  isLive: () => collab.isLive.value,
  currentSheet,
  sheetNames,
  switchSheet,
})

const isDownloadingUnmoved = ref(false)
async function downloadUnmovedSheet() {
  isDownloadingUnmoved.value = true
  try {
    await downloadUnmoved(props.collabSession.nodeId, currentTitle.value || props.title || '')
  } finally {
    isDownloadingUnmoved.value = false
  }
}

async function _openCollab() {
  await _startEngine()
  let state
  try {
    state = await collab.open()
  } catch (error) {
    console.error('[sheets] could not open the live room', error)
    collabState.value = 'failed'
    loadError.value = {
      kind: 'collab',
      message: __('Check your connection, then reload.'),
    }
    return true
  }
  collabState.value = state
  if (state === 'old' || state === 'unmoved') {
    loadError.value = { kind: state === 'old' ? 'moving' : 'unmoved', message: '' }
    return true
  }
  if (state !== 'live') return false
  if (collab.server()) void _readImportNotes()
  isDayFirst.value = collab.isDayFirst.value
  _refreshShown()
  _resyncDefinedNames()
  _setRoute((cmd) => collab.dispatch(cmd), collab.typedInputs)
  if (props.title != null) currentTitle.value = props.title
  _afterWorkbookLoaded()
  _keepPreviewTab()
  void _recomputeAllPivots()
  return true
}

function _afterWorkbookLoaded() {
  const restored = grid.viewSnapshot?.()
  if (restored) {
    freezeRows.value = restored.freezeRows || 0
    freezeCols.value = restored.freezeCols || 0
    const filterHidden = new Set(sortFilter.computeHiddenRows(currentSheet.value))
    manualHiddenRows.clear()
    for (const r of restored.hiddenRows || []) if (!filterHidden.has(r)) manualHiddenRows.add(r)
    manualHiddenCols.clear()
    for (const c of restored.hiddenCols || []) manualHiddenCols.add(c)
  }
  _applyHiddenRows()
  syncNames()
  const last = _lastTab() ?? legacyCurrent.value
  if (
    !props.focused &&
    !props.followUser &&
    !grid.isEditing?.() &&
    !openingEdits.hasHeld() &&
    last &&
    last !== currentSheet.value &&
    sheetNames.value.includes(last)
  )
    switchSheet(last)
  _rememberTab = true
  const active = grid.getActiveCell()
  activeCell.value = active
  _showInputInFormulaBar(active)
  refreshActiveFormat()
  _syncNumberFormat(active)
  syncFlags()
  _fitWrappedRowsSoon()
}
let _fitOnNextCells = false
function _fitWrappedRowsSoon() {
  _fitOnNextCells = true
  void _fitWrappedRows()
}
async function _fitWrappedRows() {
  await document.fonts?.ready
  await grid?.fitWrappedRows?.()
}

const versionNotice = ref(null)
async function _openVersion() {
  const body = isOnNewSync(props.version) ? null : readSheetBody(props.version)
  if (body) {
    await loadBody(body, { inDrive: true })
    _afterWorkbookLoaded()
    void _recomputeAllPivots()
    return
  }
  if (!isOnNewSync(props.version)) {
    await _startEngine()
    versionNotice.value = __(
      'This version is from before Sheets moved to its new format. Make a copy to see it.',
    )
    return
  }
  try {
    const { showVersion } = await import('../../sync/editor/versions')
    const shown = await showVersion(props.version, _glueStores(), _startEngineOn)
    isDayFirst.value = shown.isDayFirst
  } catch (error) {
    console.error('[sheets] could not show a version', error)
    loadError.value = { kind: 'other', message: __("This version can't be shown.") }
    return
  }
  _afterWorkbookLoaded()
}
function showChanges(cells) {
  grid?.setDiffOverlay(cells ? changedCellMap(cells) : null)
  grid?.setActiveDiffSheet(currentSheet.value)
}
watch(currentSheet, (sheet) => grid?.setActiveDiffSheet(sheet))

async function _loadInitialData() {
  syncFlags()
  if (props.version) return _openVersion()
  if (props.collabSession && props.id && (await _openCollab())) return
  if (props.id) {
    await loadSheet(props.id)
    if (collabState.value === 'failed') collab.showFailedImport(importedFrom.value)
    if (props.title != null) currentTitle.value = props.title
    _afterWorkbookLoaded()
  } else {
    await _startEngine()
    syncFlags()
    _rememberTab = true
  }
}

let _markLoaded
const _loaded = new Promise((resolve) => (_markLoaded = resolve))
onMounted(async () => {
  _setupGridInstance()
  _setupEventListeners()
  try {
    await _loadInitialData()
  } finally {
    isInitialLoad.value = false
    _markLoaded()
    openingEdits.release()
  }
  refocusIfIdle()
})
let _unmounted = false
onBeforeUnmount(() => {
  _unmounted = true
  const closing = props.collabSession
    ? collab.close().then(() => (collabState.value = 'closed'))
    : null
  if (closing) void closing.finally(_stopEngine)
  else _stopEngine()
  gridWrapRef.value?.removeEventListener('scroll', _pinGridWrapScroll)
  ro?.disconnect()
  grid?.destroy()
  window.removeEventListener('keydown', onSheetKey)
  document.removeEventListener('paste', onDocPaste)
  document.removeEventListener('copy', onDocCopy)
  document.removeEventListener('cut', onDocCut)
  document.removeEventListener('mousedown', _onDocMouseDown)
  window.removeEventListener('focus', refocusIfIdle)
  document.removeEventListener('visibilitychange', refocusIfIdle)
  window.removeEventListener('beforeunload', _onBeforeUnload)
  document.removeEventListener('visibilitychange', _saveWhenHidden)
})

function hasUnsavedChanges() {
  return saveState.value !== 'clean' && !collab.status.value?.isKeptOnDevice
}
function _onEngineCrash(reason) {
  console.error('[sheets] IronCalc worker crashed:', reason)
  loadError.value = { kind: 'crashed', message: reason }
}
function reloadPage() {
  if (props.focused) {
    emit('reopen')
    return
  }
  window.location.reload()
}
function _onBeforeUnload(e) {
  if (!hasUnsavedChanges() || readOnly.value) return
  void flushSave().catch(() => {})
  if (props.focused) return
  e.preventDefault()
  e.returnValue = ''
}
function _saveWhenHidden() {
  if (document.visibilityState === 'hidden' && !readOnly.value) void flushSave().catch(() => {})
}
function flushSave() {
  return collab.flush()
}

function _captureFormatsRange(rect, sheetName) {
  const out = {}
  if (!rect) return out
  const sn = sheetName || currentSheet.value
  for (let r = rect.r0; r <= rect.r1; r++) {
    for (let c = rect.c0; c <= rect.c1; c++) {
      const id = cellId(r, c)
      out[id] = formats.getCellFormat(id, sn) || null
    }
  }
  return out
}

function _recordFormatOp(ids, sn, mutate) {
  const beforeFormats = {}
  for (const id of ids) beforeFormats[id] = formats.getCellFormat(id, sn) || null
  mutate()
  const afterFormats = {}
  for (const id of ids) afterFormats[id] = formats.getCellFormat(id, sn) || null
  history.pushOp({
    opType: 'format',
    subSheet: sn,
    beforeFormats,
    afterFormats,
  })
}

function _captureValidationRange(rect, sheetName) {
  const out = {}
  if (!rect) return out
  const sn = sheetName || currentSheet.value
  for (let r = rect.r0; r <= rect.r1; r++) {
    for (let c = rect.c0; c <= rect.c1; c++) {
      const id = cellId(r, c)
      out[id] = validation.get(id, sn) || null
    }
  }
  return out
}

function _pasteAffectedRects(destSel) {
  const rects = destSel ? [destSel] : []
  const src = clipboard.getSourceSel()
  if (src) {
    const anch = parseCellId(activeCell.value)
    if (anch)
      rects.push({
        r0: anch.row,
        c0: anch.col,
        r1: anch.row + (src.r1 - src.r0),
        c1: anch.col + (src.c1 - src.c0),
      })
    if (clipboard.getMode() === 'cut' && clipboard.getSourceSheet() === currentSheet.value)
      rects.push(src)
  }
  return rects
}

function _cutSourceElsewhere(sn) {
  const sheetName = clipboard.getSourceSheet()
  if (clipboard.getMode() !== 'cut' || !sheetName || sheetName === sn) return null
  return { sheet: sheetName, rect: clipboard.getSourceSel() }
}

const {
  protectionNotice,
  flashProtected: _flashProtected,
  rectBlocked: _rectBlocked,
  cellBlocked: _cellBlocked,
  cellsBlocked: _cellsBlocked,
  cellSilentlyProtected: _cellSilentlyProtected,
  fillDestBlocked: _fillDestBlocked,
  protectSelection,
  unprotectSelection,
  toggleSheetProtection,
  selectionHasProtectedRange,
  tabMenuSheetLocked,
} = useProtection({
  protection,
  currentSheet,
  contextMenu,
  tabMenu,
  history,
  getGrid: () => grid,
  markDirty: () => {
    isDirty.value = true
  },
})

function _diffRefs(before, after) {
  const ids = new Set([...Object.keys(before || {}), ...Object.keys(after || {})])
  return [...ids].filter((id) => before?.[id] !== after?.[id])
}

function onSave() {
  void flushSave().catch(() => {})
}

function onFormulaInput(e) {
  formulaValue.value = e.target.value
  _setTypedCell({
    sheet: currentSheet.value,
    cell: activeCell.value,
  })
  updateAc(e.target.value, e.target.selectionStart)
}
function onFormulaBlur(e) {
  e.target.scrollTop = 0
  closeAc()
}
function onFormulaKey(e) {
  if (acVisible.value) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      acIdx.value = Math.min(acIdx.value + 1, acItems.value.length - 1)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      acIdx.value = Math.max(acIdx.value - 1, 0)
      return
    }
    if ((e.key === 'Tab' || e.key === 'Enter') && acItems.value[acIdx.value]) {
      e.preventDefault()
      commitAc(acItems.value[acIdx.value])
      return
    }
    if (e.key === 'Escape') {
      acItems.value = []
      return
    }
  }
  const ac = autoCloseKey(e.key, e.target.value, e.target.selectionStart, e.target.selectionEnd)
  if (ac) {
    e.preventDefault()
    const el = e.target
    formulaValue.value = ac.value
    updateAc(ac.value, ac.caret)
    nextTick(() => el.setSelectionRange(ac.caret, ac.caret))
    return
  }
  if (isLineBreakKey(e) && !e.target.readOnly) {
    e.preventDefault()
    e.target.setRangeText('\n', e.target.selectionStart, e.target.selectionEnd, 'end')
    e.target.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault()
    _commitFormulaBarSoon()
    canvasRef.value?.focus()
  }
  if (e.key === 'Escape') {
    _cancelFormulaBar()
    canvasRef.value?.focus()
  }
}

function _commitFormulaBarSoon() {
  if (!isOpening.value) return _commitFormulaBar()
  const value = formulaValue.value
  whenOpen(() => {
    formulaValue.value = value
    _commitFormulaBar()
  })
}
function _commitFormulaBar() {
  const homeSheet = editingHomeSheet.value
  const homeCell = editingHomeCell.value
  const targetSheet = homeSheet || currentSheet.value
  const typedId = homeCell || activeCell.value
  const targetId = _typedCell ? merge.resolveId(typedId, targetSheet) : typedId
  if (_cellBlocked(targetId, targetSheet)) {
    editingHomeSheet.value = null
    editingHomeCell.value = null
    _setTypedCell(null)
    _showInputInFormulaBar(targetId, targetSheet)
    return
  }
  const value = formulaValue.value
  const before = _inputAt(targetId, targetSheet) ?? ''
  if (homeSheet && homeSheet !== currentSheet.value) {
    switchSheet(homeSheet, {
      preserveEdit: true,
    })
  }
  _typeInputs(targetSheet, { [targetId]: value })
  editingHomeSheet.value = null
  editingHomeCell.value = null
  _setTypedCell(null)
  if (before !== value) {
    const op = {
      opType: 'edit',
      subSheet: targetSheet,
      cellRefs: [targetId],
      before: { [targetId]: before },
      after: { [targetId]: value },
      summary: 'Edit cell',
    }
    const rowH = _refitRowsFor(targetSheet, { [targetId]: value })
    if (rowH) {
      op.beforeRowH = rowH.before
      op.afterRowH = rowH.after
    }
    history.pushOp(op)
    syncFlags()
    isDirty.value = true
  }
  _maybeAutoLink(
    [
      {
        id: targetId,
        value,
        before,
      },
    ],
    targetSheet,
  )
}
function _cancelFormulaBar() {
  const homeSheet = editingHomeSheet.value
  const homeCell = editingHomeCell.value
  if (homeSheet && homeSheet !== currentSheet.value) {
    switchSheet(homeSheet)
    activeCell.value = homeCell
    _showInputInFormulaBar(homeCell, homeSheet)
  } else {
    _showInputInFormulaBar(activeCell.value)
  }
  editingHomeSheet.value = null
  editingHomeCell.value = null
  _setTypedCell(null)
}

const {
  fillFromHandle: _fillFromHandle,
  fillDown,
  fillRight,
} = useFill({
  getGrid: () => grid,
  currentSheet,
  formats,
  merge,
  validation,
  condFormat,
  history,
  isDirty,
  syncFlags,
  markEdited,
  readInputs: _readInputs,
  writeInputs: _writeInputs,
  captureFormatsRange: _captureFormatsRange,
  captureValidationRange: _captureValidationRange,
  diffRefs: _diffRefs,
  rectBlocked: _rectBlocked,
  refitRowsFor: _refitRowsFor,
  readEngineFormats: _readEngineFormats,
  hasTypedFormat: _hasTypedFormat,
  readTypedFormats: _readTypedCells,
  dateOrder,
})

const clipboardHas = ref(false)

function _insertRowsColsFromSelection() {
  if (readOnly.value) return
  const s = grid?.getSelection?.()
  if (!s) return
  if (s.mode === 'col') {
    contextMenu.targetCol = s.c0
    doInsertCol(false, s.c1 - s.c0 + 1)
  } else {
    contextMenu.targetRow = s.r0
    doInsertRow(false, s.r1 - s.r0 + 1)
  }
}
function _deleteRowsColsFromSelection() {
  if (readOnly.value) return
  const s = grid?.getSelection?.()
  if (!s) return
  if (s.mode === 'col') {
    contextMenu.targetCol = s.c0
    doDeleteCol()
  } else {
    contextMenu.targetRow = s.r0
    doDeleteRow()
  }
}
const interactedWithin = useInteractionWithin(
  (target) => !!sheetRoot.value && sheetRoot.value.contains(target),
)
const ownsKeyboard = () => !props.focused || interactedWithin.value
function refocusIfIdle() {
  if (!props.focused) _refocusGridIfIdle()
}
function onSheetKey(event) {
  if (ownsKeyboard()) onGlobalKey(event)
}
const { onGlobalKey, onGridKey } = useShortcuts({
  ownsKeyboard,
  formulaInputEl: () => formulaInputRef.value,
  cellEditorEl: () => grid?.editorElement ?? null,
  undo,
  redo,
  onSave,
  toggleFmt: heldTools.toggleFmt,
  repeatLast: whileOpening(() => repeatLast()),
  toggleShowFormulas,
  showFindReplace,
  openFindReplace,
  openHyperlinkDialog,
  openCommentPanel,
  openQuickFilterForActive,
  contextMenu,
  tabMenu,
  commentPanel,
  dropdownPanel,
  splitText,
  revertSplitPreview: _revertSplitPreview,
  closeSplit: _closeSplit,
  clipboard,
  clipboardHas,
  setMarchingAnts: (v) => grid?.setMarchingAnts(v),
  fillDown: whileOpening(() => fillDown()),
  fillRight: whileOpening(() => fillRight()),
  insertRowsCols: whileOpening(() => _insertRowsColsFromSelection()),
  deleteRowsCols: whileOpening(() => _deleteRowsColsFromSelection()),
  applyNumberFormat: whileOpening((kind) => onNumberFormatChange(kind)),
  pasteValues: whileOpening(() => doPasteSpecial('values')),
  clearFormatting: heldTools.clearFormatting,
  hideRows: whileOpening(_atActiveCell(doHideRows)),
  hideCols: whileOpening(_atActiveCell(doHideCols)),
  enterText: (text) => grid?.enterText(text),
  shortcutsOpen: showShortcutsHelp,
  focusNameBox: () => nameBoxRef.value?.focus(),
  setAlign: whileOpening((...a) => setAlign(...a)),
  applyBorder: heldTools.applyBorder,
  unhideRows: whileOpening(() => doUnhideAllRows()),
  unhideCols: whileOpening(() => doUnhideAllCols()),
  pasteFormats: whileOpening(() => doPasteSpecial('formats')),
  switchSheetBy: _switchSheetBy,
  addSheet: heldTools.addSheet,
  print: (kind) => print(kind),
  insertChart: () => openChartDialog(),
  openVersionHistory: () => emit('open-versions'),
  openContextMenuAtCell: _openContextMenuAtCell,
  openMenu: (key) => menuBarRef.value?.openByKey(key, _focusReturner()) ?? false,
  openTabMenuByKey: _openTabMenuByKey,
  readOnly: () => viewOnly.value,
})

const {
  refocusGridIfIdle: _refocusGridIfIdle,
  onDocCopy,
  onDocCut,
  onDocPaste,
  doPasteSpecial,
} = useClipboard({
  clipboard,
  getGrid: () => grid,
  canvasRef,
  formulaInputRef,
  gridWrapRef,
  readOnly,
  isOpening: () => isOpening.value,
  holdEdit: (run) => whenOpen(run),
  currentSheet,
  activeCell,
  clipboardHas,
  contextMenu,
  condFormat,
  history,
  isDirty,
  syncFlags,
  rectBlocked: _rectBlocked,
  flashProtected: _flashProtected,
  showInput: _showInputInFormulaBar,
  readInputs: _readInputs,
  pasteAffectedRects: _pasteAffectedRects,
  cutSourceElsewhere: _cutSourceElsewhere,
  captureFormatsRange: _captureFormatsRange,
  captureValidationRange: _captureValidationRange,
  diffRefs: _diffRefs,
  refitRowsFor: _refitRowsFor,
  ownsKeyboard,
})

function _syncViewMirrors() {
  const v = grid?.viewSnapshot?.()
  if (!v) return
  freezeRows.value = v.freezeRows || 0
  freezeCols.value = v.freezeCols || 0
  manualHiddenRows.clear()
  for (const r of v.hiddenRows || []) manualHiddenRows.add(r)
  manualHiddenCols.clear()
  for (const c of v.hiddenCols || []) manualHiddenCols.add(c)
}
function _afterHistoryNavigate(id) {
  _repopulateGrid()
  _applyHiddenRows()
  _syncViewMirrors()
  syncNames()
  commentPanel.open = false
  activeCell.value = id
  _showInputInFormulaBar(id)
  refreshActiveFormat()
  _syncNumberFormat(id)
  syncFlags()
  grid?.setMarchingAnts(null)
  clipboard.clear()
  clipboardHas.value = false
  isDirty.value = true
}

let _numFmtSeq = 0
let _numMarkSeq = 0
async function _markNumberFormat() {
  const seq = ++_numMarkSeq
  const sn = currentSheet.value
  const ids = markedIds()
  const sel = grid?.getSelection()
  const own = (id) => formats.get(id, sn).numberFormat || ''
  if (!ids?.length || !sel) {
    selectionNumberFormat.value = null
    return
  }
  const engine = ids.some((id) => !own(id))
    ? await _readEngineFormats(sel, sn).catch(() => null)
    : {}
  if (seq !== _numMarkSeq) return
  selectionNumberFormat.value = engine ? numberFormatMark(ids, own, engine) : null
}
function _syncNumberFormat(id) {
  scheduleMenuMarks({ numberFormat: true })
  const sn = currentSheet.value
  const ours = formats.get(id, sn).numberFormat || ''
  activeNumberFormat.value = ours
  const seq = ++_numFmtSeq
  const p = parseCellId(id)
  if (ours || !p) return
  _readEngineFormats({ r0: p.row, c0: p.col, r1: p.row, c1: p.col }, sn)
    .then((fmts) => {
      if (seq === _numFmtSeq) activeNumberFormat.value = numFmtFromEngine(fmts[id], { dates: true })
    })
    .catch(() => {})
}
function toggleNumberFmt(type) {
  onNumberFormatChange(activeNumberFormatType.value === type ? '' : type)
}

let _copiedFormat = null
let _paintTargetPicked = false
function toggleFormatPainter() {
  if (isPaintingFormat.value) {
    isPaintingFormat.value = false
    _copiedFormat = null
    return
  }
  _copiedFormat = { ...formats.get(grid?.getActiveCell() ?? 'A1', currentSheet.value) }
  if (activeNumberFormat.value) _copiedFormat.numberFormat = activeNumberFormat.value
  isPaintingFormat.value = true
}
function _startPainting(e) {
  if (!isPaintingFormat.value || e.button !== 0) return
  _paintTargetPicked = false
  window.addEventListener('mouseup', () => _paintTargetPicked && _applyPaintedFormat(), {
    once: true,
  })
}
async function _applyPaintedFormat() {
  const source = _copiedFormat
  if (!isPaintingFormat.value || !source) return
  isPaintingFormat.value = false
  _copiedFormat = null
  const { r0, r1 } = grid.getSelection()
  await paintFormat(source)
  if (source.textWrap) await grid.refitRows(r0, r1)
  grid.render()
  _syncNumberFormat(grid.getActiveCell())
}
async function onNumberFormatChange(value) {
  await setNumberFormat(value)
  _syncNumberFormat(activeCell.value)
}

function openCommentPanel() {
  if (!grid) return
  const id = activeCell.value
  const p = parseCellId(id)
  const cv = canvasRef.value?.getBoundingClientRect()
  const cell = p && grid.getCellRect ? grid.getCellRect(p.row, p.col) : null
  commentPanel.cell =
    cv && cell
      ? { left: cv.left + cell.x, top: cv.top + cell.y, width: cell.width, height: cell.height }
      : { left: (cv?.left ?? 100) + 60, top: (cv?.top ?? 100) + 40, width: 0, height: 0 }
  if (commentPanel.open) _keepNoteDraft()
  commentPanel.id = id
  commentPanel.sheet = currentSheet.value
  commentPanel.draft = noteDrafts.take(commentPanel.sheet, id)
  _loadCommentThread()
  commentPanel.seq++
  commentPanel.open = true
}
const noteDrafts = createNoteDrafts()
function _keepNoteDraft() {
  noteDrafts.keep(commentPanel.sheet, commentPanel.id, commentPanel.draft)
}
watch(
  () => commentPanel.open,
  (open) => {
    if (open) return
    _keepNoteDraft()
    _refocusGridAfterDialog()
  },
)

function _loadCommentThread() {
  const t = comments.getThread(commentPanel.id, currentSheet.value)
  commentPanel.thread = t ? t.thread : []
  commentPanel.resolved = t ? t.resolved : false
}

function _afterCommentChange() {
  _loadCommentThread()
  notesPanel.rev++
  grid?.render()
  history.push()
  isDirty.value = true
}
function addCommentReply() {
  const text = commentPanel.draft.trim()
  if (!text) return
  comments.addReply(
    commentPanel.id,
    {
      author: userId.value,
      name: userFullName.value,
      text,
    },
    currentSheet.value,
  )
  commentPanel.draft = ''
  _afterCommentChange()
}
function toggleResolveComment() {
  comments.resolve(commentPanel.id, !commentPanel.resolved, currentSheet.value)
  _afterCommentChange()
}
function deleteCommentReply(i) {
  comments.removeReply(commentPanel.id, i, currentSheet.value)
  _afterCommentChange()
  if (commentPanel.thread.length) return
  commentPanel.draft = ''
  commentPanel.open = false
}
function deleteComment() {
  comments.clear(commentPanel.id, currentSheet.value)
  commentPanel.draft = ''
  commentPanel.open = false
  notesPanel.rev++
  grid?.render()
  history.push()
  isDirty.value = true
}

const { notesPanel, allNotes, notesGrouped, toggleNotesPanel, jumpToNote } = useNotesPanel({
  comments,
  sheetNames,
  currentSheet,
  activeCell,
  getGrid: () => grid,
  switchSheet: (n) => switchSheet(n),
  openCommentPanel: () => openCommentPanel(),
  onOpened: () => emit('notes-opened'),
})

function goToCell(sheetName, id) {
  if (!grid || !sheetNames.value.includes(sheetName)) return false
  const p = parseCellId(id)
  if (!p) return false
  if (sheetName !== currentSheet.value) switchSheet(sheetName)
  nextTick(() => grid.moveTo(p.row, p.col))
  return true
}

function _draftEdit() {
  const target = editingHomeCell.value
    ? {
        sheet: editingHomeSheet.value,
        cell: editingHomeCell.value,
      }
    : _typedCell
  if (!target) return null
  const committed = _inputAt(target.cell, target.sheet) ?? ''
  if (String(committed ?? '') === String(formulaValue.value ?? '')) return null
  return {
    ...target,
    value: formulaValue.value,
  }
}
defineExpose({
  activeCell,
  currentSheet,
  sheetNames,
  saveState,
  flushSave,
  get hasLoadError() {
    return loadError.value !== null
  },
  get isCollab() {
    return collabOn.value
  },
  restoreVersion: restoreCollabVersion,
  loseAccess: (lost) => collab.loseAccess(lost),
  regainAccess: (mayEdit) => collab.regainAccess(mayEdit),
  workbookJson: () => workbookJson(_draftEdit()),
  hasDraft: () => _draftEdit() !== null,
  hasUnsentWork: () => collab.hasUnsent(),
  goToCell,
  closeNotes: () => {
    notesPanel.open = false
  },
  whenLoaded: () => _loaded,
  docState: () => collab.docState(),
  showChanges,
  exportXLSX,
})
async function restoreCollabVersion(seq, bytes) {
  const notice = await collab.restore(Number(seq), bytes)
  if (!notice.isRestored) throw new Error(notice.message)
  return notice.message
}
function addNoteFromPanel() {
  openCommentPanel()
}

function fromContextMenu(action) {
  contextMenu.open = false
  action()
}

const validationDialogRef = ref(null)
function _selectionHasRule() {
  const sn = currentSheet.value
  if (!grid) return !!validation.get(activeCell.value, sn)
  const { r0, c0, r1, c1 } = grid.getSelection()
  return Object.keys(validation.getAll(sn)).some((id) => {
    const p = parseCellId(id)
    return !!p && p.row >= r0 && p.row <= r1 && p.col >= c0 && p.col <= c1
  })
}
function openValidationDialog() {
  validationDialogRef.value?.open(
    validation.shown(activeCell.value, currentSheet.value, dateOrder()),
    _selectionHasRule(),
  )
}
async function _applyValidation(picked) {
  const rule = typedRule(picked, dateOrder())
  const ids = selectionIds()
  const sn = currentSheet.value
  if (rule.type !== 'checkbox') {
    for (const id of ids) validation.set(id, rule, sn)
    grid?.render()
    history.push()
    isDirty.value = true
    return
  }
  const inputs = await _readIds(ids, sn)
  const beforeValidation = {}
  const afterValidation = {}
  for (const id of ids) {
    beforeValidation[id] = validation.get(id, sn) || null
    validation.set(id, rule, sn)
    afterValidation[id] = rule
  }
  const blanks = ids.filter((id) => (inputs[id] ?? '') === '')
  const before = Object.fromEntries(blanks.map((id) => [id, '']))
  const after = Object.fromEntries(blanks.map((id) => [id, 'FALSE']))
  if (blanks.length) _writeInputs(sn, after)
  const op = {
    opType: 'edit',
    subSheet: sn,
    cellRefs: blanks,
    before,
    after,
    beforeValidation,
    afterValidation,
    summary: 'Insert checkboxes',
  }
  history.pushOp(op)
  grid?.render()
  syncFlags()
  isDirty.value = true
}
function removeValidation() {
  const ids = selectionIds()
  const sn = currentSheet.value
  for (const id of ids) validation.clear(id, sn)
  grid?.render()
  history.push()
  isDirty.value = true
}
function openDropdown(id, rule, pos = {}) {
  if (rule?.type !== 'list') return
  dropdownPanel.id = id
  dropdownPanel.options = rule.options
  dropdownPanel.rule = rule
  dropdownPanel.value = _inputAt(id) ?? ''
  dropdownPanel.x = pos.x ?? 0
  dropdownPanel.y = pos.y ?? 0
  dropdownPanel.w = pos.w ?? 120
  dropdownPanel.seq++
  dropdownPanel.open = true
}
watch(
  () => dropdownPanel.open,
  (open) => open || _refocusGridAfterDialog(),
)
watch([activeCell, currentSheet], ([id], [, sheetBefore]) => {
  if (dropdownPanel.open && (id !== dropdownPanel.id || currentSheet.value !== sheetBefore))
    dropdownPanel.open = false
})
function editDropdownOptions() {
  dropdownPanel.open = false
  openValidationDialog()
}
async function pickDropdownOption(opt) {
  const id = dropdownPanel.id
  const sn = currentSheet.value
  dropdownPanel.open = false
  if (_cellBlocked(id, sn)) return
  const before = { [id]: await _readInput(id, sn) }
  const after = { [id]: String(opt) }
  _typeInputs(sn, after)
  _pushEditOp(sn, before, after, 'Edit cell')
  recomputePivotsForSheet(sn)
}

async function toggleCheckbox(id) {
  const sn = currentSheet.value
  const before = { [id]: await _readInput(id, sn) }
  const after = { [id]: before[id].toUpperCase() === 'TRUE' ? 'FALSE' : 'TRUE' }
  _writeInputs(sn, after)
  _pushEditOp(sn, before, after, 'Toggle checkbox')
  recomputePivotsForSheet(sn)
}

const cfDialogRef = ref(null)
function openCfDialog(existingId) {
  cfDialogRef.value?.open(existingId, grid?.getSelection())
}
function _onCfChanged() {
  history.push()
  syncFlags()
  grid?.render()
  isDirty.value = true
}

async function _findCells(query, sheet, options) {
  const cells = await _findInputs(sheet, query, options)
  return cells.map(({ row, col, input }) => ({ id: cellId(row - 1, col - 1), input }))
}
async function _replaceCells(before, after, sn) {
  if (sn !== currentSheet.value) return
  await _overwriteInputs(sn, after)
  _pushEditOp(sn, before, after, 'Replace')
}
function closeFindReplace() {
  showFindReplace.value = false
  canvasRef.value?.focus?.()
}
function onNavigateTo(id) {
  if (!grid) return
  const p = parseCellId(id)
  if (!p) return
  grid.moveTo(p.row, p.col)
}

const {
  slicerVersion,
  activeSlicers,
  insertSlicer,
  removeSlicer,
  toggleSlicerValue,
  selectAllSlicer,
  clearSlicerValues,
  changeSlicerColumn,
  startSlicerDrag,
} = useSlicers({
  sortFilter,
  slicers,
  currentSheet,
  activeCell,
  contextMenu,
  history,
  getGrid: () => grid,
  getGridOrigin: () => canvasRef.value?.getBoundingClientRect() ?? null,
  usedCellIds: () => _usedCellIds(),
  charts: () => chartList.value,
  detectContiguousBlock: _detectContiguousBlock,
  repopulateGrid: () => _repopulateGrid(),
  applyHiddenRows: () => _applyHiddenRows(),
  markDirty: () => {
    isDirty.value = true
  },
})

function _refocusGridAfterDialog() {
  setTimeout(_refocusGridIfIdle)
}

function onNameBoxEnter(e) {
  const text = e.target.value
  const [rows, cols] = grid ? [grid.getTotalRows(), grid.getTotalCols()] : [0, 0]
  const range = grid && parseNameBox(text, rows, cols)
  if (range) {
    grid.moveTo(range.r0, range.c0)
    if (range.r0 !== range.r1 || range.c0 !== range.c1 || range.mode !== 'cell')
      grid.setSelection(range)
  } else if (grid) {
    _sayOutsideSheet(text, rows, cols)
  }
  onNameBoxDone()
}
function _sayOutsideSheet(text, rows, cols) {
  const over = nameBoxOverflow(text, rows, cols)
  if (!over) return
  const name = text.trim().toUpperCase()
  toast.warning(
    over === 'rows'
      ? __('{0} is outside this sheet ({1} rows)', [name, rows.toLocaleString()])
      : __('{0} is outside this sheet ({1} columns)', [name, cols.toLocaleString()]),
  )
}
function onNameBoxDone() {
  nameBoxTyped.value = null
  canvasRef.value?.focus()
}

const tabsBarRef = ref(null)
function startTabRename(name) {
  tabMenu.open = false
  tabsBarRef.value?.startRenaming(name)
}
function renameSheetInPlace(oldName, newName) {
  if (readOnly.value || !_renameSheet(oldName, newName)) return false
  namedRanges.renameSheet(oldName, newName)
  _syncDefinedNames()
  history.push()
  isDirty.value = true
  return true
}
function doDuplicateSheet(name) {
  tabMenu.open = false
  _duplicateSheet(name)
  history.push()
  isDirty.value = true
}
function setTabColor(name, color) {
  tabColors.set(name, color || null)
  markEdited()
}
function dropSheetNames(name) {
  namedRanges.deleteSheet(name)
  _syncDefinedNames()
}
function deleteSheetAndNames(name) {
  if (!_deleteSheet(name)) return false
  dropSheetNames(name)
  return true
}
function doDeleteSheet(name) {
  tabMenu.open = false
  if (deleteSheetAndNames(name)) {
    history.push()
    isDirty.value = true
  }
}
function _onDocMouseDown(e) {
  const menus = document.querySelectorAll('.sn-ctx-menu, .sn-cp-pop, .sn-comment-panel')
  let inside = false
  for (const el of menus)
    if (el.contains(e.target)) {
      inside = true
      break
    }
  if (!inside) {
    contextMenu.open = false
    tabMenu.open = false
    dropdownPanel.open = false
    if (splitText.open) {
      _revertSplitPreview()
      _closeSplit()
    }
  }
}

async function _structural(axis, map, forward, { copyFormats, ...change } = {}) {
  const sn = currentSheet.value
  const server = collab.server()
  if (server) {
    const { type, payload } = forward
    const at = (axis === 'row' ? payload.row : payload.col) - 1
    const { count, delta } = payload
    return server.arrange({ type, sheet: sn, at, count, delta, ...change })
  }
  _dispatch(_command(forward.type, { sheet: sn, ...forward.payload }))
  const engines = [
    formats,
    merge,
    comments,
    validation,
    protection,
    condFormat,
    sortFilter,
    namedRanges,
    charts,
    pivot,
  ]
  if (axis === 'row') {
    for (const e of engines) e.remapRows(map, sn)
    grid.remapRowsMeta(map)
  } else {
    for (const e of [...engines, slicers]) e.remapCols(map, sn)
    grid.remapColsMeta(map)
  }
  copyFormats?.(sn)
  _syncDefinedNames()
  history.push()
  syncFlags()
  _afterStructural(sn)
  return true
}

function _afterStructural(sn) {
  _repopulateGrid()
  _applyHiddenRows()
  grid?.render?.()
  recomputePivotsForSheet(sn)
}

function _targetRows() {
  return selectedLines('row', grid?.getSelection(), contextMenu.targetRow)
}
function _targetCols() {
  return selectedLines('col', grid?.getSelection(), contextMenu.targetCol)
}

async function _insertLines(axis, at, source, count) {
  const sheet = currentSheet.value
  const typed = await _typedFormats(axis, source, sheet)
  if (sheet !== currentSheet.value) return
  const payload = axis === 'row' ? { row: at + 1, count } : { col: at + 1, count }
  const type = axis === 'row' ? 'insertRows' : 'insertColumns'
  const copyFormats = insertedLineCopy(axis, at, source, count, typed, formats)
  const change = { copyFormats, like: source, numberFormats: typed }
  _structural(axis, insertMap(at, count), { type, payload }, change)
}

function doInsertRow(below = false, count = _targetRows().count) {
  contextMenu.open = false
  const rows = _targetRows()
  const at = below ? rows.start + rows.count : rows.start
  return _insertLines('row', at, below ? at - 1 : at, count)
}

const zoomLevel = ref(1)
function zoomBy(delta) {
  const next = Math.round(((grid?.getZoom() ?? 1) + delta) * 10) / 10
  grid?.setZoom(next)
  zoomLevel.value = grid?.getZoom() ?? 1
}
function resetZoom() {
  grid?.setZoom(1)
  zoomLevel.value = 1
}

function setFontFamily(keyOrStack) {
  setFontStack(FONT_FAMILY_STACK[keyOrStack] || keyOrStack)
}
const _clampFont = (v) => Math.max(8, Math.min(72, v))
function adjustFontSize(delta) {
  const next = (size) => _clampFont(ptToPx(pxToPt(size) + delta))
  formatOp('adjustFontSize', [delta], fontSizeOps(formats, next))
}

function setFontSize(px) {
  const n = _clampFont(Number(px) || DEFAULT_FONT_SIZE)
  formatOp(
    'setFontSize',
    [n],
    fontSizeOps(formats, () => n),
  )
}

function _autoLinkChange(id, value, before, sn) {
  const url = detectHyperlink(String(value ?? ''))
  const prev = formats.getCellFormat(id, sn).hyperlink || null
  if (url)
    return prev === url
      ? null
      : {
          id,
          url,
        }
  return prev && isAutoLinkText(before, prev)
    ? {
        id,
        url: null,
      }
    : null
}

function _maybeAutoLink(cells, sn) {
  const changes = cells.map((c) => _autoLinkChange(c.id, c.value, c.before, sn)).filter(Boolean)
  if (!changes.length) return
  _recordFormatOp(
    changes.map((c) => c.id),
    sn,
    () => {
      for (const { id, url } of changes)
        formats.applyToRange(
          [id],
          {
            hyperlink: url,
          },
          sn,
        )
    },
  )
  refreshActiveFormat()
  grid?.render()
  syncFlags()
}
const hyperlinkDialogRef = ref(null)
function openHyperlinkDialog() {
  const id = activeCell.value
  const fmt = formats.get(id, currentSheet.value)
  hyperlinkDialogRef.value?.open(_inputAt(id) ?? '', fmt.hyperlink || '')
}
async function confirmHyperlink({ text, url: rawUrl }) {
  const url = (rawUrl || '').trim()
  if (!url) return
  const id = activeCell.value
  const sh = currentSheet.value
  if (_cellBlocked(id, sh)) return
  const before = { [id]: await _readInput(id, sh) }
  const after = { [id]: text }
  const fmtOf = () => {
    const f = formats.getCellFormat(id, sh)
    return f ? { ...f } : null
  }
  const beforeFormats = { [id]: fmtOf() }
  if (text !== before[id]) _writeInputs(sh, after)
  formats.applyToRange(
    [id],
    {
      hyperlink: url,
    },
    sh,
  )
  const op = {
    opType: 'edit',
    subSheet: sh,
    cellRefs: [id],
    before,
    after,
    beforeFormats,
    afterFormats: { [id]: fmtOf() },
    summary: 'Insert link',
  }
  history.pushOp(op)
  refreshActiveFormat()
  grid?.render()
  syncFlags()
  isDirty.value = true
}
function removeHyperlink() {
  const id = activeCell.value
  const sh = currentSheet.value
  formats.applyToRange(
    [id],
    {
      hyperlink: null,
    },
    sh,
  )
  history.push()
  refreshActiveFormat()
  grid?.render()
  syncFlags()
  isDirty.value = true
}

const {
  linkCard,
  onLinkHover: _onLinkHover,
  onLinkCardEnter,
  onLinkCardLeave,
  onGridRender: onLinkGridRender,
  openLinkCardUrl,
  editLinkCardCell,
  unlinkLinkCardCell,
  replaceLinkWithTitle,
} = useLinkCard({
  formats,
  currentSheet,
  activeCell,
  formulaValue,
  readOnly,
  gridWrapRef,
  getGrid: () => grid,
  inputAt: _inputAt,
  readInput: _readInput,
  writeInputs: _writeInputs,
  cellBlocked: (id, sn) => _cellBlocked(id, sn),
  cellSilentlyProtected: (id, sn) => _cellSilentlyProtected(id, sn),
  recordFormatOp: (ids, sn, mutate) => _recordFormatOp(ids, sn, mutate),
  pushEditOp: (sn, before, after, summary, extra) => _pushEditOp(sn, before, after, summary, extra),
  refreshActiveFormat: () => refreshActiveFormat(),
  syncFlags: () => syncFlags(),
  markDirty: () => {
    isDirty.value = true
  },
  openHyperlinkDialog: () => openHyperlinkDialog(),
  freezeRows,
  freezeCols,
})

function openInsertMany(kind, below = false) {
  contextMenu.open = false
  insertMany.kind = kind
  insertMany.below = below
  const selected = (kind === 'row' ? _targetRows() : _targetCols()).count
  insertMany.count = selected > 1 ? selected : 5
  showInsertManyDialog.value = true
}
function confirmInsertMany() {
  const n = Math.max(1, Math.min(1000, parseInt(insertMany.count, 10) || 1))
  showInsertManyDialog.value = false
  if (insertMany.kind === 'row') doInsertRow(insertMany.below, n)
  else doInsertCol(insertMany.below, n)
}
function doDeleteRow() {
  contextMenu.open = false
  const { start, count } = _targetRows()
  _structural('row', deleteMap(start, count), {
    type: 'deleteRows',
    payload: { row: start + 1, count },
  })
}

function doInsertCol(right = false, count = _targetCols().count) {
  contextMenu.open = false
  const cols = _targetCols()
  const at = right ? cols.start + cols.count : cols.start
  return _insertLines('col', at, right ? at - 1 : at, count)
}
function doDeleteCol() {
  contextMenu.open = false
  const { start, count } = _targetCols()
  _structural('col', deleteMap(start, count), {
    type: 'deleteColumns',
    payload: { col: start + 1, count },
  })
}

async function _moveLines(axis, from, to, count) {
  if (to >= from && to <= from + count) return
  const dest = to <= from ? to : to - count
  const delta = dest - from
  const forward =
    axis === 'row'
      ? { type: 'moveRows', payload: { row: from + 1, count, delta } }
      : { type: 'moveColumns', payload: { col: from + 1, count, delta } }
  if (!(await _structural(axis, moveMap(from, to, count), forward))) return
  const [r0, r1, c0, c1] =
    axis === 'row' ? [dest, dest + count - 1, 0, 1e7] : [0, 1e7, dest, dest + count - 1]
  grid.setSelection({ r0, c0, r1, c1, mode: axis })
}

function doMoveCol(fromCol, toCol, count = 1) {
  contextMenu.open = false
  return _moveLines('col', fromCol, toCol, count)
}

function doMoveRow(fromRow, toRow, count = 1) {
  return _moveLines('row', fromRow, toRow, count)
}

function doMoveColLeft() {
  const c = contextMenu.targetCol
  if (c > 0) doMoveCol(c, c - 1, 1)
}
function doMoveColRight() {
  const c = contextMenu.targetCol
  doMoveCol(c, c + 2, 1)
}
async function doAutoFitCol() {
  contextMenu.open = false
  const { start, count } = _targetCols()
  await grid?.autoFitCol(start, start + count - 1, { dataInSelection: true })
  history.push()
  isDirty.value = true
}
async function doAutoFitRow() {
  contextMenu.open = false
  const { start, count } = _targetRows()
  await grid?.autoFitRow(start, start + count - 1, { dataInSelection: true })
  history.push()
  isDirty.value = true
}

function applyBorder(preset) {
  if (!grid) return
  const border = borderFrom(borderStyle.value, borderColor.value)
  drawBorders(formats, merge, currentSheet.value, grid.getSelection(), preset, border)
  markEdited()
  grid.render()
}
const { toggleMerge } = useMerge({
  getGrid: () => grid,
  currentSheet,
  merge,
  history,
  syncFlags,
  markDirty: () => {
    isDirty.value = true
  },
})

function doFreezeRow() {
  contextMenu.open = false
  freezeRows.value = contextMenu.targetRow + 1
  grid?.setFreeze(freezeRows.value, freezeCols.value)
  history.push()
  isDirty.value = true
}
function doFreezeCol() {
  contextMenu.open = false
  freezeCols.value = contextMenu.targetCol + 1
  grid?.setFreeze(freezeRows.value, freezeCols.value)
  history.push()
  isDirty.value = true
}
function toggleGridlines() {
  const sheet = currentSheet.value
  hiddenGridlines.set(sheet, hiddenGridlines.get(sheet) ? null : true)
  markEdited()
  grid?.render()
}
function doUnfreezeRows() {
  contextMenu.open = false
  freezeRows.value = 0
  grid?.setFreeze(freezeRows.value, freezeCols.value)
  history.push()
  isDirty.value = true
}
function doUnfreezeCols() {
  contextMenu.open = false
  freezeCols.value = 0
  grid?.setFreeze(freezeRows.value, freezeCols.value)
  history.push()
  isDirty.value = true
}

const {
  manualHiddenRows,
  applyHiddenRows: _applyHiddenRows,
  hideRowsByHand,
  unhideAllRowsByHand,
} = useHiddenRows({
  getGrid: () => grid,
  currentSheet,
  sortFilter,
  onPainted: () => slicerVersion.value++,
  onFailure: (e) => showFailure(__("Couldn't apply the filter"), e, 'sheets-filter'),
})
const manualHiddenCols = reactive(new Set())
function _applyHiddenCols() {
  grid?.setHiddenCols(new Set(manualHiddenCols))
}
function doHideRows() {
  contextMenu.open = false
  if (!grid) return
  hideRowsByHand(linesToHide('row', grid.getSelection(), contextMenu.targetRow))
  history.push()
  isDirty.value = true
}
function doHideCols() {
  contextMenu.open = false
  if (!grid) return
  for (const c of linesToHide('col', grid.getSelection(), contextMenu.targetCol))
    manualHiddenCols.add(c)
  _applyHiddenCols()
  history.push()
  isDirty.value = true
}
function doUnhideAllRows() {
  contextMenu.open = false
  unhideAllRowsByHand()
  history.push()
  isDirty.value = true
}
function doUnhideAllCols() {
  contextMenu.open = false
  manualHiddenCols.clear()
  _applyHiddenCols()
  history.push()
  isDirty.value = true
}

function diffCells(cells, getCell) {
  const before = {},
    after = {}
  for (const { id, value } of cells) {
    const previous = getCell(id)
    if (previous !== value) {
      before[id] = previous
      after[id] = value
    }
  }
  return {
    before,
    after,
    refs: Object.keys(after),
  }
}

function markEdited() {
  history.push()
  syncFlags()
  isDirty.value = true
}

const { pushEditOp: _pushEditOp } = useEditOps({
  currentSheet,
  history,
  syncFlags,
  isDirty,
  refitRowsFor: _refitRowsFor,
})

function _cellDisplay(id) {
  if (showFormulas.value) return _inputAt(id) ?? _paintedInput(id) ?? ''
  if (parseSparkline(_paintedInput(id))) return ''
  return _withNumberFormat(id, _displayValue(id, currentSheet.value))
}

function _withNumberFormat(id, text) {
  const { numberFormat } = formats.get(id, currentSheet.value)
  return numberFormat ? applyNumberFmt(text, numberFormat, isDayFirst.value) : text
}

async function _readDisplays(ids) {
  const sheet = currentSheet.value
  const cells = ids.map(parseCellId).map(({ row, col }) => ({ row: row + 1, col: col + 1 }))
  const read = await _readCells({ sheet, cells, what: ['display', 'input'] })
  if (currentSheet.value !== sheet) return null
  return new Map(
    read.cells.map(({ row, col, display, input }) => {
      const id = cellId(row - 1, col - 1)
      if (showFormulas.value) return [id, input]
      return [id, parseSparkline(input) ? '' : _withNumberFormat(id, display)]
    }),
  )
}

function _onEngineVersion() {
  condFormat?.invalidate()
  chartDataVersion.value++
  setTimeout(_refreshUsedCells)
  computeSelectionStats()
  _refreshFormulaBar()
  scheduleMenuMarks({ numberFormat: true })
  const sn = currentSheet.value
  if (!sortFilter.hasFilter(sn)) return
  sortFilter
    .refresh(sn)
    .then(() => slicerVersion.value++)
    .catch(() => {})
}

function _showInputInFormulaBar(id, sn = currentSheet.value) {
  const known = _inputAt(id, sn)
  if (known !== undefined) {
    formulaValue.value = known
    return
  }
  formulaValue.value = ''
  const p = parseCellId(id)
  if (!p || !_client()) return
  _readCells({ sheet: sn, cells: [{ row: p.row + 1, col: p.col + 1 }], what: ['input'] })
    .then(({ cells }) => {
      if (activeCell.value === id && currentSheet.value === sn && !_typedCell) {
        formulaValue.value = cells[0]?.input ?? ''
      }
    })
    .catch((e) => {
      if (_client()) console.error('[sheets] readCells failed', e)
    })
}

function _refreshFormulaBar() {
  const id = activeCell.value
  const sn = currentSheet.value
  const p = parseCellId(id)
  if (!p || !_client() || _typedCell) return
  _readCells({ sheet: sn, cells: [{ row: p.row + 1, col: p.col + 1 }], what: ['input'] })
    .then(({ cells }) => {
      if (activeCell.value === id && currentSheet.value === sn && !_typedCell) {
        formulaValue.value = cells[0]?.input ?? ''
      }
    })
    .catch(() => {})
}

function _expandGridTo(maxCol, maxRow) {
  const neededCols = maxCol + 1
  const neededRows = maxRow + 1
  if (grid.getTotalCols && grid.expandCols && neededCols > grid.getTotalCols())
    grid.expandCols(neededCols - grid.getTotalCols())
  if (grid.getTotalRows && grid.expandRows && neededRows > grid.getTotalRows())
    grid.expandRows(neededRows - grid.getTotalRows())
}

function _repopulateGrid() {
  if (!grid) return
  grid.render?.()
  _refreshUsedCells()
}

const _sparks = new Map()
function _sparklineAt(id) {
  const sn = currentSheet.value
  const input = _paintedInput(id, sn)
  const ref = parseSparkline(input)
  if (!ref || !_client()) return null
  const key = `${input}\0${_client().getVersion()}`
  const hit = _sparks.get(`${sn}\0${id}`)
  if (hit && (hit.key === key || hit.reading)) return hit.spec
  const entry = { key, spec: hit?.spec ?? null, reading: true }
  _sparks.set(`${sn}\0${id}`, entry)
  _readRect(ref.sheet ?? sn, ref)
    .then(({ displays }) => {
      entry.spec = sparkSpec(displays.flat(), ref.type, ref.color)
      grid?.render?.()
    })
    .catch((e) => console.error('[sheets] sparkline read failed', e))
    .finally(() => {
      entry.reading = false
    })
  return entry.spec
}
function toggleShowFormulas() {
  showFormulas.value = !showFormulas.value
  _repopulateGrid()
}
</script>

<style scoped src="./SheetEditor.css"></style>

<!-- Unscoped rules for menus and popovers frappe-ui teleports to <body>. -->
<style src="./SheetEditor.global.css"></style>
