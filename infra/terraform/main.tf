variable "account_id" { type = string }
variable "hostname" { type = string }
variable "owner" {
  type      = string
  sensitive = true
}
resource "cloudflare_d1_database" "console" {
  account_id       = var.account_id
  name             = "business-console"
  read_replication = { mode = "disabled" }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_service_token" "agent" {
  account_id = var.account_id
  name       = "business-console-reader"
  duration   = "8760h"
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_service_token" "publisher" {
  account_id = var.account_id
  name       = "business-console-publisher"
  duration   = "8760h"
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_policy" "owner" {
  account_id       = var.account_id
  name             = "Business Console owner"
  decision         = "allow"
  include          = [{ email = { email = var.owner } }]
  connection_rules = { rdp = {} }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_policy" "agent" {
  account_id       = var.account_id
  name             = "Business Console reader"
  decision         = "non_identity"
  include          = [{ service_token = { token_id = cloudflare_zero_trust_access_service_token.agent.id } }]
  connection_rules = { rdp = {} }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_policy" "publisher" {
  account_id       = var.account_id
  name             = "Business Console publisher"
  decision         = "non_identity"
  include          = [{ service_token = { token_id = cloudflare_zero_trust_access_service_token.publisher.id } }]
  connection_rules = { rdp = {} }
  lifecycle { prevent_destroy = true }
}
resource "cloudflare_zero_trust_access_application" "console" {
  for_each = {
    owner     = { domain = var.hostname, policy = cloudflare_zero_trust_access_policy.owner.id }
    agent     = { domain = "${var.hostname}/agent/*", policy = cloudflare_zero_trust_access_policy.agent.id }
    publisher = { domain = "${var.hostname}/publisher/*", policy = cloudflare_zero_trust_access_policy.publisher.id }
  }
  account_id                 = var.account_id
  type                       = "self_hosted"
  name                       = "Business Console ${each.key}"
  domain                     = each.value.domain
  destinations               = [{ type = "public", uri = each.value.domain }]
  policies                   = [{ id = each.value.policy, precedence = 1 }]
  session_duration           = "24h"
  auto_redirect_to_identity  = false
  enable_binding_cookie      = false
  options_preflight_bypass   = false
  http_only_cookie_attribute = each.key == "owner"
  lifecycle { prevent_destroy = true }
}
output "database" { value = cloudflare_d1_database.console.id }
output "audiences" { value = { for k, app in cloudflare_zero_trust_access_application.console : k => app.aud } }
output "client_id" {
  value     = cloudflare_zero_trust_access_service_token.agent.client_id
  sensitive = true
}
output "client_secret" {
  value     = cloudflare_zero_trust_access_service_token.agent.client_secret
  sensitive = true
}

output "publisher_client_id" {
  value     = cloudflare_zero_trust_access_service_token.publisher.client_id
  sensitive = true
}
output "publisher_client_secret" {
  value     = cloudflare_zero_trust_access_service_token.publisher.client_secret
  sensitive = true
}

resource "cloudflare_r2_bucket" "popularity" {
  account_id = var.account_id
  name       = "game-popularity-v1"
  location   = "apac"
  lifecycle { prevent_destroy = true }
}
