import json
from DateTime import DateTime

portal_catalog = context.getPortalObject().portal_catalog
# only the results of the official test suites are published
test_result_kw = {'portal_type': 'Test Result',
                  'simulation_state': 'public_stopped',
                  'source_project__validation_state': 'validated'}

last_date_dict = {}
for row in portal_catalog(
    select_dict={'source_project__relative_url': None,
                 'title': None,
                 'last_creation_date': 'MAX(catalog.creation_date)'},
    group_by=['source_project__relative_url', 'title'],
    creation_date={'query': DateTime() - 30, 'range': 'min'},
    **test_result_kw):
  last_date_dict[row.source_project__relative_url, row.title] = row.last_creation_date

result_dict = {}
if last_date_dict:
  for row in portal_catalog(
      select_list=['source_project__relative_url', 'title', 'creation_date', 'string_index'],
      title={'query': [key[1] for key in last_date_dict], 'key': 'ExactMatch'},
      creation_date=list(last_date_dict.values()),
      **test_result_kw):
    key = (row.source_project__relative_url, row.title)
    if last_date_dict.get(key) == row.creation_date:
      del last_date_dict[key]
      status_dict = result_dict.setdefault(row.source_project__relative_url,
                                           {'total': 0, 'failed': 0})
      status_dict['total'] = status_dict['total'] + 1
      if row.string_index != 'PASS':
        status_dict['failed'] = status_dict['failed'] + 1
return json.dumps(result_dict, indent=2)
