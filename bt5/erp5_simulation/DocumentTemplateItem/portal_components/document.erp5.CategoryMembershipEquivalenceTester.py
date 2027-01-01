# -*- coding: utf-8 -*-

##############################################################################
#
# Copyright (c) 2008-2009 Nexedi SA and Contributors. All Rights Reserved.
#
# WARNING: This program as such is intended to be used by professional
# programmers who take the whole responsibility of assessing all potential
# consequences resulting from its eventual inadequacies and bugs
# End users who are looking for a ready-to-use solution with commercial
# guarantees and support are strongly adviced to contract a Free Software
# Service Company
#
# This program is Free Software; you can redistribute it and/or
# modify it under the terms of the GNU General Public License
# as published by the Free Software Foundation; either version 2
# of the License, or (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program; if not, write to the Free Software
# Foundation, Inc., 59 Temple Place - Suite 330, Boston, MA  02111-1307, USA.
#
##############################################################################

from AccessControl import ClassSecurityInfo
from Acquisition import aq_base
from Products.ERP5Type.Core.Predicate import Predicate
from Products.ERP5Type import Permissions, PropertySheet
from Products.ERP5Type.TransactionalVariable import getTransactionalVariable
from erp5.component.mixin.EquivalenceTesterMixin import EquivalenceTesterMixin

class CategoryMembershipEquivalenceTester(Predicate, EquivalenceTesterMixin):
  """
  The purpose of this divergence tester is to check the
  consistency between delivery movement and simulation movement
  for a specific category.
  """
  meta_type = 'ERP5 Category Membership Equivalence Tester'
  portal_type = 'Category Membership Equivalence Tester'
  add_permission = Permissions.AddPortalContent

  # Declarative security
  security = ClassSecurityInfo()
  security.declareObjectProtected(Permissions.AccessContentsInformation)

  # Declarative properties
  property_sheets = (   PropertySheet.Base
                      , PropertySheet.XMLObject
                      , PropertySheet.CategoryCore
                      , PropertySheet.DublinCore
                      , PropertySheet.EquivalenceTester
                      , PropertySheet.SolverSelection
                     )

  @staticmethod
  def _getTestedPropertyValue(movement, property): # pylint: disable=redefined-builtin
    # What about using getCategoryMembershipList for Simulation Movements ?
    # Memoize per transaction for persistent movements: the same
    # movement is compared against many counterparts during expansion
    # (hash-key generation, _compare, getUpdatablePropertyDict), and
    # its acquired categories cannot change without editing it, which
    # sets _p_changed and bypasses the cache. Temp/new movements
    # always bypass as well.
    aq_movement = aq_base(movement)
    if not getattr(aq_movement, '_p_changed', True):
      cache = getTransactionalVariable().setdefault(
        'categoryMembershipTestedPropertyValueCache', {})
      cache_key = (aq_movement, property)
      try:
        return list(cache[cache_key])
      except KeyError:
        pass
      value = movement.getAcquiredCategoryMembershipList(property)
      cache[cache_key] = tuple(value)
      return value
    return movement.getAcquiredCategoryMembershipList(property)

  @staticmethod
  def getTestedPropertyText(movement, property): # pylint: disable=redefined-builtin
    return ",".join([x.getTitleOrId() for x in movement.getAcquiredValueList(property)])

  def _compare(self, prevision_movement, decision_movement, sorted=sorted): # pylint: disable=redefined-builtin,arguments-differ
    """
    If prevision_movement and decision_movement don't match, it returns a
    list : (prevision_value, decision_value, message, mapping)
    """
    tested_property = self.getTestedProperty()
    if getattr(decision_movement, 'isPropertyRecorded',
               lambda x:False)(tested_property):
      decision_value = decision_movement.getRecordedProperty(tested_property)
      # The following may be only for compatibility. Although current code does
      # not seem to produce non-list values here, we really have existing data
      # with such values, e.g. aggregate=None.
      if not isinstance(decision_value, (list, tuple)):
        if decision_value is None:
          decision_value = []
        else:
          decision_value = [decision_value]
    else:
      decision_value = self._getTestedPropertyValue(decision_movement,
                                                    tested_property)
    prevision_value = self._getTestedPropertyValue(prevision_movement,
                                                   tested_property)


    # XXX do we have configurable parameter for this divergence tester ?
    # like ambiguity...
    if sorted(decision_value) != sorted(prevision_value):
      # Only computed on mismatch: resolving the translated title is
      # expensive and the title is unused when values match.
      property_name = getattr(self, 'getTranslatedTestedPropertyTitle', lambda: None)() or \
                      tested_property
      return (
        prevision_value, decision_value,
        'There is difference of ${property_name} between decision \
          ${decision_value} and prevision ${prevision_value}',
        dict(property_name=property_name,
             prevision_value=self.getTestedPropertyText(
                               prevision_movement, tested_property),
             decision_value=self.getTestedPropertyText(
                               decision_movement, tested_property)))
    return None
