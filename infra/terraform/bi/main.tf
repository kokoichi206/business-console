terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }
}
variable "project" { type = string }
variable "property" { type = string }
provider "google" {
  project = var.project
}
resource "google_service_account" "reader" {
  account_id   = "console-bi-reader"
  display_name = "Console reports reader"
}
resource "google_project_iam_member" "jobs" {
  project = var.project
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.reader.member
}
resource "google_bigquery_dataset_iam_member" "reports" {
  for_each   = toset(["analytics_reports", "cloudflare_reports"])
  project    = var.project
  dataset_id = each.key
  role       = "roles/bigquery.dataViewer"
  member     = google_service_account.reader.member
}
# 初回出力時に GA4 がデータセットを作成するため、対象名で読み取りを制限する。
resource "google_project_iam_member" "events" {
  project = var.project
  role    = "roles/bigquery.dataViewer"
  member  = google_service_account.reader.member
  condition {
    title      = "Read GA4 event export"
    expression = "resource.name == 'projects/${var.project}/datasets/analytics_${var.property}' || resource.name.startsWith('projects/${var.project}/datasets/analytics_${var.property}/tables/events_')"
  }
}
