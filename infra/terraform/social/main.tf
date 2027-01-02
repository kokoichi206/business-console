terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }
}
variable "project" { type = string }
provider "google" { project = var.project }
resource "google_bigquery_dataset" "archive" {
  dataset_id = "social_reports"
  location   = "asia-northeast1"
}
resource "google_bigquery_table" "history" {
  dataset_id = google_bigquery_dataset.archive.dataset_id
  table_id   = "history"
  schema     = jsonencode(concat([for name in ["platform", "account", "post_id", "source", "resolution", "post_text", "post_url"] : { name = name, type = "STRING", mode = "NULLABLE" }], [for name in ["observed_at", "published_at", "imported_at"] : { name = name, type = "TIMESTAMP", mode = "NULLABLE" }], [{ name = "metrics", type = "RECORD", mode = "REPEATED", fields = [for field in ["metric", "amount", "raw", "precision_kind", "unit"] : { name = field, type = field == "amount" ? "INTEGER" : "STRING", mode = "NULLABLE" }] }]))
}
resource "google_bigquery_table" "views" {
  for_each = {
    posts               = "SELECT platform,account,post_id,published_at,post_text,post_url FROM source_rows QUALIFY ROW_NUMBER() OVER(PARTITION BY platform,account,post_id ORDER BY source='x_api' DESC,observed_at DESC)=1"
    observations        = "SELECT * EXCEPT(metrics), ARRAY_LENGTH(metrics)>0 AS has_values FROM source_rows"
    observation_metrics = "SELECT platform,account,post_id,source,observed_at,resolution,m.metric,m.amount AS value,m.raw AS raw_value,m.precision_kind AS precision,m.unit FROM source_rows CROSS JOIN UNNEST(metrics) m"
  }
  dataset_id = google_bigquery_dataset.archive.dataset_id
  table_id   = each.key
  view {
    query          = "WITH source_rows AS (SELECT * FROM `${var.project}.social_reports.${google_bigquery_table.history.table_id}`) ${each.value}"
    use_legacy_sql = false
  }
}
resource "google_service_account" "writer" {
  account_id   = "console-social-writer"
  display_name = "Social observation replication"
}
resource "google_project_iam_member" "jobs" {
  project = var.project
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.writer.member
}
resource "google_bigquery_table_iam_member" "history" {
  dataset_id = google_bigquery_dataset.archive.dataset_id
  table_id   = google_bigquery_table.history.table_id
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.writer.member
}
resource "google_bigquery_dataset_iam_member" "reader" {
  dataset_id = google_bigquery_dataset.archive.dataset_id
  role       = "roles/bigquery.dataViewer"
  member     = "serviceAccount:console-bi-reader@${var.project}.iam.gserviceaccount.com"
}
