type FrappeUi = typeof import('frappe-ui')

export async function withShellComponents(importOriginal: () => Promise<FrappeUi>) {
  const [
    original,
    BottomSheet,
    DesktopShell,
    PageHeader,
    PageHeaderTitle,
    ScrollArea,
    Sidebar,
    Skeleton,
  ] = await Promise.all([
    importOriginal(),
    import('../../../../node_modules/frappe-ui/src/components/BottomSheet/BottomSheet.vue'),
    import('../../../../node_modules/frappe-ui/src/components/DesktopShell/DesktopShell.vue'),
    import('../../../../node_modules/frappe-ui/src/components/PageHeader/PageHeader.vue'),
    import('../../../../node_modules/frappe-ui/src/components/PageHeader/PageHeaderTitle.vue'),
    import('../../../../node_modules/frappe-ui/src/components/ScrollArea/ScrollArea.vue'),
    import('../../../../node_modules/frappe-ui/src/components/Sidebar/Sidebar.vue'),
    import('../../../../node_modules/frappe-ui/src/components/Skeleton/Skeleton.vue'),
  ])
  return {
    ...original,
    BottomSheet: BottomSheet.default,
    DesktopShell: DesktopShell.default,
    PageHeader: PageHeader.default,
    PageHeaderTitle: PageHeaderTitle.default,
    ScrollArea: ScrollArea.default,
    Sidebar: Sidebar.default,
    Skeleton: Skeleton.default,
  }
}
