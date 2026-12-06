import PeopleIcon from '@/apps/people/AreaIcon.vue'
import type { AreaDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export { peoplePaletteSearch } from './paletteSearch'

export const peopleArea: AreaDefinition = {
  id: 'people',
  label: () => __('People'),
  icon: PeopleIcon,
  to: '/people',
  skeleton: { sidebarTitle: () => __('People'), pane: 'list' },
  placement: 'account',
  menuIcon: 'lucide-users',
  requires: ['jmap'],
  loadRoutes: () => import('@/apps/people/routes'),
}
