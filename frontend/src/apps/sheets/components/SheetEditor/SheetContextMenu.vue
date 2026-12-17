<template>
  <PointMenu
    :position="{ left: menu.x + 'px', top: menu.y + 'px' }"
    :options="options"
    @close="emit('close')"
  >
    <template #group-label="{ group }">
      <span class="sn-ctx-note">{{ group.group }}</span>
    </template>
  </PointMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

import PointMenu from './PointMenu.vue'

type ContextMenu = {
  x: number
  y: number
  targetCol: number
  mode: 'cell' | 'colHeader' | 'rowHeader'
}

type Action = {
  label: string
  icon: string
  onClick: () => void
  disabled?: boolean
  theme?: 'red'
}
type Submenu = {
  label: string
  icon: string
  submenu: { group: string; options: Action[] }[]
}
type Item = Action | Submenu

const props = defineProps<{
  menu: ContextMenu
  freezeRows: number
  freezeCols: number
  hasHiddenRows: boolean
  hasHiddenCols: boolean
  canPaste: boolean
  rangeProtected: boolean
  canArrange: boolean
  rowCount: number
  colCount: number
}>()
const emit = defineEmits<{
  'insert-row': [below: boolean]
  'insert-col': [right: boolean]
  'insert-many': [kind: 'row' | 'col']
  'delete-row': []
  'delete-col': []
  'move-col-left': []
  'move-col-right': []
  'auto-fit-row': []
  'auto-fit-col': []
  'hide-rows': []
  'hide-cols': []
  'unhide-all-rows': []
  'unhide-all-cols': []
  'freeze-row': []
  'freeze-col': []
  'unfreeze-rows': []
  'unfreeze-cols': []
  'paste-special': [kind: 'values' | 'formats' | 'formulas']
  sort: [dir: 'asc' | 'desc']
  'sort-range': []
  validation: []
  'cond-format': []
  protect: []
  unprotect: []
  'split-text': []
  pivot: []
  chart: []
  slicer: []
  link: []
  close: []
}>()

const insertLabels = computed(() => {
  const { rowCount: rows, colCount: cols } = props
  return {
    above: rows > 1 ? __('Insert {0} rows above', [rows]) : __('Insert row above'),
    below: rows > 1 ? __('Insert {0} rows below', [rows]) : __('Insert row below'),
    left: cols > 1 ? __('Insert {0} columns left', [cols]) : __('Insert column left'),
    right: cols > 1 ? __('Insert {0} columns right', [cols]) : __('Insert column right'),
  }
})
const removeLabels = computed(() => {
  const { rowCount: rows, colCount: cols } = props
  return {
    deleteRows: rows > 1 ? __('Delete {0} rows', [rows]) : __('Delete row'),
    deleteCols: cols > 1 ? __('Delete {0} columns', [cols]) : __('Delete column'),
    hideRows: rows > 1 ? __('Hide {0} rows', [rows]) : __('Hide row'),
    hideCols: cols > 1 ? __('Hide {0} columns', [cols]) : __('Hide column'),
  }
})

const options = computed(() => {
  const locked = !props.canArrange
  const arrange = (item: Action): Action => ({ ...item, disabled: locked })
  const when = <T,>(cond: boolean, item: T) => (cond ? [item] : [])
  const submenu = (label: string, icon: string, groups: Action[][]): Submenu => ({
    label,
    icon,
    submenu: groups.flatMap((options) => (options.length ? [{ group: '', options }] : [])),
  })

  const insertRowAbove = arrange({
    label: insertLabels.value.above,
    icon: 'lucide-arrow-up-to-line',
    onClick: () => emit('insert-row', false),
  })
  const insertRowBelow = arrange({
    label: insertLabels.value.below,
    icon: 'lucide-arrow-down-to-line',
    onClick: () => emit('insert-row', true),
  })
  const insertColLeft = arrange({
    label: insertLabels.value.left,
    icon: 'lucide-arrow-left-to-line',
    onClick: () => emit('insert-col', false),
  })
  const insertColRight = arrange({
    label: insertLabels.value.right,
    icon: 'lucide-arrow-right-to-line',
    onClick: () => emit('insert-col', true),
  })
  const deleteRows = arrange({
    label: removeLabels.value.deleteRows,
    icon: 'lucide-rows-3',
    theme: 'red',
    onClick: () => emit('delete-row'),
  })
  const deleteCols = arrange({
    label: removeLabels.value.deleteCols,
    icon: 'lucide-columns-3',
    theme: 'red',
    onClick: () => emit('delete-col'),
  })
  const autoFitWidth = {
    label: __('Auto-fit width'),
    icon: 'lucide-move-horizontal',
    onClick: () => emit('auto-fit-col'),
  }
  const autoFitHeight = {
    label: __('Auto-fit height'),
    icon: 'lucide-move-vertical',
    onClick: () => emit('auto-fit-row'),
  }
  const freezeRows = [
    {
      label: __('Freeze rows up to this row'),
      icon: 'lucide-panel-top',
      onClick: () => emit('freeze-row'),
    },
    ...when(props.freezeRows > 0, {
      label: __('Unfreeze rows'),
      icon: 'lucide-panel-top-dashed',
      onClick: () => emit('unfreeze-rows'),
    }),
  ]
  const freezeCols = [
    {
      label: __('Freeze columns up to this column'),
      icon: 'lucide-panel-left',
      onClick: () => emit('freeze-col'),
    },
    ...when(props.freezeCols > 0, {
      label: __('Unfreeze columns'),
      icon: 'lucide-panel-left-dashed',
      onClick: () => emit('unfreeze-cols'),
    }),
  ]
  const sorts = [
    arrange({
      label: __('Sort A → Z'),
      icon: 'lucide-arrow-down-a-z',
      onClick: () => emit('sort', 'asc'),
    }),
    arrange({
      label: __('Sort Z → A'),
      icon: 'lucide-arrow-down-z-a',
      onClick: () => emit('sort', 'desc'),
    }),
    arrange({
      label: __('Sort range…'),
      icon: 'lucide-arrow-down-wide-narrow',
      onClick: () => emit('sort-range'),
    }),
  ]

  let groups: Item[][]
  if (props.menu.mode === 'colHeader') {
    groups = [
      [
        insertColLeft,
        insertColRight,
        arrange({
          label: __('Insert N columns…'),
          icon: 'lucide-plus',
          onClick: () => emit('insert-many', 'col'),
        }),
        deleteCols,
      ],
      [
        ...when(
          props.menu.targetCol > 0,
          arrange({
            label: __('Move column left'),
            icon: 'lucide-chevron-left',
            onClick: () => emit('move-col-left'),
          }),
        ),
        arrange({
          label: __('Move column right'),
          icon: 'lucide-chevron-right',
          onClick: () => emit('move-col-right'),
        }),
      ],
      sorts,
      [
        autoFitWidth,
        {
          label: removeLabels.value.hideCols,
          icon: 'lucide-eye-off',
          onClick: () => emit('hide-cols'),
        },
        ...when(props.hasHiddenCols, {
          label: __('Unhide all columns'),
          icon: 'lucide-eye',
          onClick: () => emit('unhide-all-cols'),
        }),
      ],
      freezeCols,
    ]
  } else if (props.menu.mode === 'rowHeader') {
    groups = [
      [
        insertRowAbove,
        insertRowBelow,
        arrange({
          label: __('Insert N rows…'),
          icon: 'lucide-plus',
          onClick: () => emit('insert-many', 'row'),
        }),
        deleteRows,
      ],
      [
        autoFitHeight,
        {
          label: removeLabels.value.hideRows,
          icon: 'lucide-eye-off',
          onClick: () => emit('hide-rows'),
        },
        ...when(props.hasHiddenRows, {
          label: __('Unhide all rows'),
          icon: 'lucide-eye',
          onClick: () => emit('unhide-all-rows'),
        }),
      ],
      freezeRows,
    ]
  } else {
    groups = [
      when(
        props.canPaste,
        submenu(__('Paste special'), 'lucide-clipboard-paste', [
          [
            {
              label: __('Paste values only'),
              icon: 'lucide-clipboard-type',
              onClick: () => emit('paste-special', 'values'),
            },
            {
              label: __('Paste formats only'),
              icon: 'lucide-paintbrush',
              onClick: () => emit('paste-special', 'formats'),
            },
            {
              label: __('Paste formulas only'),
              icon: 'lucide-sigma',
              onClick: () => emit('paste-special', 'formulas'),
            },
          ],
        ]),
      ),
      [insertRowAbove, insertRowBelow, insertColLeft, insertColRight],
      [deleteRows, deleteCols],
      sorts,
      [
        { label: __('Link…'), icon: 'lucide-link', onClick: () => emit('link') },
        { label: __('Insert chart…'), icon: 'lucide-chart-bar', onClick: () => emit('chart') },
        { label: __('Insert pivot table…'), icon: 'lucide-layout', onClick: () => emit('pivot') },
        { label: __('Insert slicer'), icon: 'lucide-filter', onClick: () => emit('slicer') },
      ],
      [
        submenu(__('Resize & freeze'), 'lucide-scaling', [
          [autoFitWidth, autoFitHeight],
          [...freezeRows, ...freezeCols],
        ]),
        submenu(__('View more cell actions'), 'lucide-ellipsis-vertical', [
          [
            {
              label: __('Data validation…'),
              icon: 'lucide-square-check',
              onClick: () => emit('validation'),
            },
            {
              label: __('Conditional format…'),
              icon: 'lucide-blend',
              onClick: () => emit('cond-format'),
            },
            props.rangeProtected
              ? {
                  label: __('Remove protection'),
                  icon: 'lucide-unlock',
                  onClick: () => emit('unprotect'),
                }
              : { label: __('Protect range'), icon: 'lucide-lock', onClick: () => emit('protect') },
          ],
          [
            {
              label: __('Split text to columns'),
              icon: 'lucide-columns',
              onClick: () => emit('split-text'),
            },
          ],
        ]),
      ],
    ]
  }

  const note = __('Adding, deleting, moving and sorting need internet')
  return groups
    .filter((g) => g.length)
    .map((g, i) => ({
      key: i,
      group: i === 0 && locked ? note : '',
      options: g,
    }))
})
</script>

<style scoped>
.sn-ctx-note {
  display: block;
  width: 0;
  min-width: 100%;
  white-space: normal;
}
</style>
