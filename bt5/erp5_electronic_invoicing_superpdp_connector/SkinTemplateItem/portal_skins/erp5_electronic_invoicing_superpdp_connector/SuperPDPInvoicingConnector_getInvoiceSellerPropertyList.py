"""
Match eInvoice seller properties to ERP5 Organisation properties.

Only return existing properties, so that existing values are not replaced by empty ones.
"""

import json

seller_dict = json.loads(text_content)["en_invoice"]["seller"]

property_dict = {}

vat_code = seller_dict.get("vat_identifier", None)
if vat_code:
  property_dict["vat_code"] = vat_code

registration_identifier = seller_dict.get("legal_registration_identifier", {})
if registration_identifier.get("scheme", "0000") == "0002" and registration_identifier.get("value", None):
  property_dict["corporate_registration_code"] = registration_identifier["value"]

return property_dict
