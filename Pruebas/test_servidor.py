"""Standalone tests for the local Stremio mock and preview fixtures."""
import unittest

import servidor


class StremioMockTests(unittest.TestCase):
    def setUp(self):
        servidor.stremio("reset", {})

    def session(self, email="test@stremio.local"):
        status, response = servidor.stremio("login", {"email": email, "password": "test-password"})
        self.assertEqual(status, 200)
        return response["result"]["authKey"]

    def test_account_isolation_and_logout(self):
        first, second = self.session(), self.session("other@stremio.local")
        item = {"_id": "tt123", "_mtime": "2026-12-30T12:00:00Z", "state": {"timeOffset": 123456}}
        body = {"authKey": first, "collection": "libraryItem", "changes": [item]}
        self.assertTrue(servidor.stremio("datastorePut", body)[1]["result"]["success"])
        self.assertEqual(servidor.stremio("datastoreGet", {"authKey": second, "collection": "libraryItem", "all": True})[1]["result"], [])
        servidor.stremio("logout", {"authKey": first})
        self.assertIn("error", servidor.stremio("getUser", {"authKey": first})[1])

    def test_invalid_write_and_injected_failure(self):
        key = self.session()
        body = {"authKey": key, "collection": "libraryItem", "changes": [{"_id": "tt123"}]}
        self.assertIn("error", servidor.stremio("datastorePut", body)[1])
        servidor.stremio("fail", {"method": "datastoreGet", "count": 1})
        query = {"authKey": key, "collection": "libraryItem", "all": True}
        self.assertIn("error", servidor.stremio("datastoreGet", query)[1])
        self.assertEqual(servidor.stremio("datastoreGet", query)[1]["result"], [])

    def test_preview_catalog_is_local(self):
        manifest = servidor.preview_catalog("/manifest.json", "127.0.0.1:7020")
        stream = servidor.preview_catalog("/stream/movie/tt0000001.json", "127.0.0.1:7020")
        self.assertTrue(manifest["catalogs"])
        self.assertEqual(stream["streams"][0]["url"], "http://127.0.0.1:7020/__mock/prueba.mp4")


if __name__ == "__main__":
    unittest.main()
