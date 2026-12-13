import unittest
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError
from service import create_app


class ServiceTest(unittest.TestCase):
    def setUp(self):
        self.s3 = Mock()
        self.client = create_app(self.s3, "test-bucket").test_client()

    def test_health_does_not_depend_on_storage(self):
        self.assertEqual(self.client.get("/healthz").status_code, 200)
        self.s3.head_bucket.assert_not_called()

    def test_bucket_check_has_no_write(self):
        self.assertEqual(self.client.get("/bucket").json, {"status": "ready", "bucket": "test-bucket"})
        self.s3.head_bucket.assert_called_once_with(Bucket="test-bucket")
        self.s3.put_object.assert_not_called()

    def test_failed_storage_is_visible_in_metrics(self):
        self.s3.head_bucket.side_effect = ClientError({"Error": {"Code": "403"}}, "HeadBucket")
        self.assertEqual(self.client.get("/bucket").status_code, 503)
        self.assertIn(b'http_request_duration_seconds_count{route="/bucket",status="503"} 1.0',
                      self.client.get("/metrics").data)

    def test_missing_lab_configuration_never_contacts_aws(self):
        with patch.dict("os.environ", {}, clear=True), patch("service.boto3.client") as client:
            response = create_app().test_client().get("/bucket")
            self.assertEqual(response.status_code, 503)
            client.assert_not_called()


if __name__ == "__main__":
    unittest.main()
