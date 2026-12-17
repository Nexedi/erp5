"""
  Changes the bug state with the standard workflow dialog script, then goes to
  the new bug line, which the bug messages only list once indexed.
"""
bug_line_id_set = set(context.objectIds())
result = context.Workflow_statusModify(form_id, dialog_id, REQUEST=REQUEST, **kw)
new_bug_line_list = [bug_line for bug_line in context.contentValues(portal_type='Bug Line')
                     if bug_line.getId() not in bug_line_id_set]
if not new_bug_line_list:
  return result
new_bug_line, = new_bug_line_list
return new_bug_line.Base_redirect('view', keep_items=dict(
  portal_status_message=context.Base_translateString('Status changed.')))
