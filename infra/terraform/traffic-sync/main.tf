terraform {
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }
}

variable "project" { type = string }
variable "dataset" { type = string }

provider "google" {
  project = var.project
}

resource "google_service_account" "sync" {
  account_id   = "traffic-sync"
  display_name = "Traffic synchronization"
}

resource "google_project_iam_member" "jobs" {
  project = var.project
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.sync.member
}

resource "google_bigquery_dataset_iam_member" "reports" {
  project    = var.project
  dataset_id = var.dataset
  role       = "roles/bigquery.dataEditor"
  member     = google_service_account.sync.member
}
