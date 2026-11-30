import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  BulletList,
  FontColor,
  H2,
  InsertImage,
  InsertLink,
  Italic,
  OrderedList,
  Paragraph,
  Separator,
  type MenuItem,
} from 'frappe-ui/editor'
import { computed } from 'vue'

import EditorHeadingMenu from '@/apps/mail/components/Controls/EditorHeadingMenu.vue'
import { useScreenSize } from '@/apps/mail/utils/composables'

const HEADINGS: MenuItem = {
  label: 'Heading',
  icon: H2.icon,
  action: () => {},
  component: EditorHeadingMenu,
}

export const useEditorMenu = (dropAlignment: () => boolean = () => false) => {
  const { isMobile } = useScreenSize()
  return computed<MenuItem[]>(() => [
    Paragraph,
    HEADINGS,
    Separator,
    Bold,
    Italic,
    FontColor,
    ...(isMobile.value || dropAlignment() ? [] : [Separator, AlignLeft, AlignCenter, AlignRight]),
    Separator,
    BulletList,
    OrderedList,
    Separator,
    InsertImage,
    InsertLink,
  ])
}
