portal = context.getPortalObject()

kw['section_uid'] = -1
if context.getSourceSection():
  kw['section_uid'] = portal.Base_getSectionUidListForSectionCategory(
       context.getSourceSectionValue().getGroup(base=True))

kw['node_uid'] = [
  x.uid for x in portal.portal_catalog(
      portal_type='Account',
      strict_account_type_uid=portal.portal_categories.account_type.asset.cash.bank.getUid(),
  )] or -1
kw['default_aggregate_uid'] = context.getUid()
kw['parent_portal_type'] = ('Payment Transaction', 'Accounting Transaction')

if context.getSourcePayment():
  precision = context.getQuantityPrecisionFromResource(
    context.getSourcePaymentValue().getPriceCurrency())
  portal.REQUEST.set('precision', precision)
return portal.portal_simulation.getMovementHistoryList(**kw)
