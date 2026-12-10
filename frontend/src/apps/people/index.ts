import PeopleIcon from '@/apps/people/AreaIcon.vue'
import { peoplePaletteSearch } from '@/apps/people/paletteSearch'
import type { AreaDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export const peopleArea: AreaDefinition = {
  id: 'people',
  label: () => __('Contacts'),
  icon: PeopleIcon,
  to: '/contacts',
  skeleton: { sidebarTitle: () => __('Contacts'), pane: 'list' },
  placement: 'account',
  menuIcon: 'lucide-users',
  requires: ['jmap'],
  loadRoutes: () => import('@/apps/people/routes'),
  paletteSearch: peoplePaletteSearch,
}
