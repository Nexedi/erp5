##############################################################################
#
# Copyright (c) 2002-2026 Nexedi SA and Contributors. All Rights Reserved.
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
# Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA 02110-1301, USA.
#
##############################################################################

from functools import partial

import numpy as np

from wendelin.bigarray.array_zodb import ZBigArray

from erp5.component.test.testBigFile import BigFileTestCase, get


class TestDataArray(BigFileTestCase):
  """
  Test Data Array
  """

  def _removeDocument(self, document_to_remove):
    path = document_to_remove.getRelativeUrl()
    container, _, object_id = path.rpartition('/')
    parent = self.portal.unrestrictedTraverse(container)
    parent.manage_delObjects([object_id])
    self.commit()

  def testDataArray(self):
    """
      Test persistently saving a ZBig Array to a Data Array.
    """
    data_array = self.portal.data_array_module.newContent( \
                   portal_type = 'Data Array')
    self.assertEqual(None, data_array.getArray())
    data_array.initArray((3, 3), np.uint8)
    self.tic()

    # test array stored and we return ZBig Array instance
    persistent_zbig_array = data_array.getArray()
    self.assertEqual(ZBigArray, persistent_zbig_array.__class__)

    # try to resize its numpy "view" and check that persistent one is not saved
    # as these are differerent objects
    pure_numpy_array = persistent_zbig_array[:,:] # ZBigArray -> ndarray view of it
    pure_numpy_array = np.resize(pure_numpy_array, (4, 4))
    self.assertNotEqual(pure_numpy_array.shape, persistent_zbig_array.shape)

    # test copy numpy -> wendelin but first resize persistent one (add new one)
    data_array.initArray((4, 4), np.uint8)
    persistent_zbig_array = data_array.getArray()
    new_array = np.arange(1,17).reshape((4,4))
    persistent_zbig_array[:,:] = new_array
    self.assertEqual(new_array.shape, persistent_zbig_array.shape)
    self.assertTrue(np.array_equal(new_array, persistent_zbig_array))

    # test set element in zbig array
    persistent_zbig_array[:2, 2] = 0
    self.assertFalse(np.array_equal(new_array, persistent_zbig_array))

    # resize Zbig Array
    persistent_zbig_array = np.resize(persistent_zbig_array, (100,100))
    self.assertNotEqual(pure_numpy_array.shape, persistent_zbig_array.shape)

    # get array slice (fails)
    data_array = self.portal.data_array_module.newContent( \
                   portal_type = 'Data Array')
    shape = (1000,)
    data_array.initArray(shape, np.uint8)
    self.tic()

    persistent_zbig_array = data_array.getArray()
    new_array = np.arange(1000)
    new_array.resize(shape)

    self.assertEqual(new_array.shape, persistent_zbig_array.shape)

    persistent_zbig_array[:,] = new_array
    self.tic()

    self.assertTrue(
           np.array_equal(data_array.getArraySlice(0,100), \
                          new_array[:100]))

  def testTemporaryDataArray(self):
    """
      Test if temporary Data Array is functional.
    """
    portal = self.portal
    ndarray = np.array([[0, 1], [2, 3]])
    temporary_data_array = portal.data_array_module.newContent(
      portal_type='Data Array',
      temp_object=True
    )
    zbigarray = temporary_data_array.initArray(shape=ndarray.shape, dtype=ndarray.dtype)
    zbigarray.append(ndarray)
    self.assertTrue(np.array_equal(zbigarray[2:], ndarray))

  def testSetArrayDtypeNames(self):
    """
      Test Data Array method "setArrayDtypeNames"
    """
    data_array = self.portal.data_array_module.newContent(
      portal_type="Data Array"
    )
    self.addCleanup(self._removeDocument, data_array)
    dtype_name0, dtype_name1 = "my_dtype_name", "my_new_dtype_name"
    data_array.initArray((3,), np.dtype([(dtype_name0, np.float64)]))
    self.assertEqual(data_array.getArrayDtypeNames(), (dtype_name0,))
    data_array.setArrayDtypeNames((dtype_name1,))
    self.assertEqual(data_array.getArrayDtypeNames(), (dtype_name1,))

  def testDataArrayRangeRequestStreaming(self):
    data_array = self.portal.data_array_module.newContent(portal_type='Data Array')
    self.addCleanup(self._removeDocument, data_array)
    shape = (4, 4)
    data_array.initArray(shape, np.uint8)
    data_array.getArray()[:] = np.arange(16).reshape(shape)
    self.tic()

    check = partial(self.checkRequest, data_array)
    size = data_array.getSize()
    self.assertEqual(size, 16)

    # test GET single range
    def _(start, end):
      body = np.arange(start, end + 1, dtype=np.uint8).tobytes()
      request = get({'Range': 'bytes=%d-%d' % (start, end)})
      header_dict = {
        'Content-Range': 'bytes %d-%d/%d' % (start, end, size),
        'Content-Length': str(len(body))
      }
      check(request, {}, b'', body, 206, header_dict)

    _(0, 3)
    _(4, 7)
    _(15, 15)
    _(0, 15)

    # test GET single range: unsatisfiable range -> 416, no body
    check(get({'Range': 'bytes=100-110'}), {}, b'', b'', 416,
          {'Content-Range': 'bytes */%d' % size, 'Content-Length': str(size)})

    # multiple ranges -> 206 multipart/byteranges (boundary is random,
    # so this one cannot use the `_` helper / checkRequest and is manual)
    request = get({'Range': 'bytes=0-1,5-6'})
    ret = data_array.index_html(request, request.RESPONSE)
    self.assertEqual(request.RESPONSE.getStatus(), 206)
    self.assertEqual(request.RESPONSE.stdout.getvalue(), b'')
    content_type = request.RESPONSE.getHeader('Content-Type')
    prefix = 'multipart/byteranges; boundary='
    self.assertTrue(content_type.startswith(prefix), content_type)
    boundary = content_type[len(prefix):].encode('latin-1')
    part_header = (b'\r\n--' + boundary + b'\r\nContent-Type: ' +
                   ('%s' % data_array.content_type).encode('latin-1') +
                   b'\r\nContent-Range: bytes ')
    expected_body = (
      part_header + b'0-1/%d\r\n\r\n' % size +
      np.arange(0, 2, dtype=np.uint8).tobytes() +
      part_header + b'5-6/%d\r\n\r\n' % size +
      np.arange(5, 7, dtype=np.uint8).tobytes() +
      b'\r\n--' + boundary + b'--\r\n')
    self.assertEqual(len(ret), len(expected_body))
    self.assertEqual(b''.join(ret), expected_body)
    self.assertEqual(request.RESPONSE.getHeader('Content-Length'),
                     str(len(expected_body)))

  def testDataArraySliceIndexRequest(self):
    """Test slice index parameter to select a sub-view of array by numpy slices"""
    data_array = self.portal.data_array_module.newContent(portal_type='Data Array')
    self.addCleanup(self._removeDocument, data_array)
    shape = (4, 4)
    data_array.initArray(shape, np.uint8)
    data_array.getArray()[:] = np.arange(16).reshape(shape)
    self.tic()
    array = np.arange(16, dtype=np.uint8).reshape(shape)

    # slice_index without list_index: return the 2D sub-view
    request = get()
    request.form['slice_index'] = [
      {'start': 1, 'stop': 3, 'step': 1},   # rows 1..2
      {'start': 2, 'stop': 4, 'step': 1},   # cols 2..3
    ]
    ret = data_array.index_html(request, request.RESPONSE)
    expected = array[1:3, 2:4].tobytes()
    self.assertEqual(request.RESPONSE.getStatus(), 200)
    self.assertEqual(request.RESPONSE.getHeader('Content-Type'),
                     'application/octet-stream')
    self.assertEqual(request.RESPONSE.stdout.getvalue(), b'')
    self.assertEqual(ret, expected)

    # slice_index with list_index: return the selected row of the sub-view
    request = get()
    request.form['slice_index'] = [
      {'start': 1, 'stop': 3, 'step': 1},   # rows 1..2
    ]
    request.form['list_index'] = 1          # 2nd row of the sub-view
    ret = data_array.index_html(request, request.RESPONSE)
    expected = array[1:3][1].tobytes()
    self.assertEqual(request.RESPONSE.getStatus(), 200)
    self.assertEqual(request.RESPONSE.getHeader('Content-Type'),
                     'application/octet-stream')
    self.assertEqual(request.RESPONSE.stdout.getvalue(), b'')
    self.assertEqual(ret, expected)

  def testDataArrayDateRangeRequest(self):
    """Test start_date/stop_date filtering selects the earliest starting and
    latest stopping records falling in range.
    """
    data_array = self.portal.data_array_module.newContent(portal_type='Data Array')
    self.addCleanup(self._removeDocument, data_array)
    dtype = np.dtype([
      ('start_date', 'M8[D]'),
      ('stop_date', 'M8[D]'),
      ('value', np.int64),
    ])
    records = np.array([
      ('2026-01-10', '2026-01-13', 100),
      ('2026-01-10', '2026-01-14', 101),
      ('2026-01-15', '2026-01-20', 102),
      ('2026-01-15', '2026-01-21', 103),
      ('2026-01-20', '2026-01-25', 104),
      ('2026-01-25', '2026-01-28', 105),
      ('2026-01-25', '2026-01-29', 106),
      ('2026-01-30', '2026-02-02', 107),
    ], dtype=dtype)
    data_array.initArray((len(records),), records.dtype)
    data_array.getArray()[:] = records
    self.tic()

    # GET with start_date/stop_date -> sub-view of records whose dates fall
    # within the range. Among the duplicated start dates (== the lower bound),
    # the FIRST occurrence is selected (argmin/argmax tie-break).
    request = get()
    request.form['start_date'] = '2026-01-15'
    request.form['stop_date'] = '2026-01-25'
    ret = data_array.index_html(request, request.RESPONSE)
    self.assertEqual(request.RESPONSE.getStatus(), 200)
    self.assertEqual(request.RESPONSE.getHeader('Content-Type'),
                     'application/octet-stream')
    self.assertEqual(request.RESPONSE.stdout.getvalue(), b'')
    self.assertEqual(ret, records[2:5].tobytes())

    # no record falls in the requested range -> empty slice
    request = get()
    request.form['start_date'] = '2026-02-10'
    request.form['stop_date'] = '2026-02-20'
    ret = data_array.index_html(request, request.RESPONSE)
    self.assertEqual(request.RESPONSE.getStatus(), 200)
    self.assertEqual(request.RESPONSE.getHeader('Content-Type'),
                     'application/octet-stream')
    self.assertEqual(request.RESPONSE.stdout.getvalue(), b'')
    self.assertEqual(ret, records[0:0].tobytes())
