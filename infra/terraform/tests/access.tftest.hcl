mock_provider "cloudflare" {}

override_resource {
  target          = cloudflare_zero_trust_access_service_token.agent
  override_during = plan
  values = {
    id = "00000000-0000-0000-0000-000000000001"
  }
}

override_resource {
  target          = cloudflare_zero_trust_access_policy.owner
  override_during = plan
  values = {
    id = "00000000-0000-0000-0000-000000000002"
  }
}

override_resource {
  target          = cloudflare_zero_trust_access_policy.agent
  override_during = plan
  values = {
    id = "00000000-0000-0000-0000-000000000003"
  }
}

override_resource {
  target          = cloudflare_zero_trust_access_service_token.publisher
  override_during = plan
  values = {
    id = "00000000-0000-0000-0000-000000000004"
  }
}

override_resource {
  target          = cloudflare_zero_trust_access_policy.publisher
  override_during = plan
  values = {
    id = "00000000-0000-0000-0000-000000000005"
  }
}

variables {
  account_id = "00000000000000000000000000000000"
  hostname   = "dashboard.example.com"
  owner      = "owner@example.com"
}

run "isolate_dashboard_and_agent" {
  command = plan

  assert {
    condition = (
      cloudflare_zero_trust_access_policy.owner.decision == "allow" &&
      one(cloudflare_zero_trust_access_policy.owner.include).email.email == var.owner &&
      cloudflare_zero_trust_access_policy.agent.decision == "non_identity" &&
      one(cloudflare_zero_trust_access_policy.agent.include).service_token.token_id == cloudflare_zero_trust_access_service_token.agent.id
    )
    error_message = "本人のメールアドレスとエージェントのサービス用トークンを別のポリシーで検証してください。"
  }

  assert {
    condition = (
      length(cloudflare_zero_trust_access_application.console) == 3 &&
      cloudflare_zero_trust_access_policy.publisher.decision == "non_identity" &&
      one(cloudflare_zero_trust_access_policy.publisher.include).service_token.token_id == cloudflare_zero_trust_access_service_token.publisher.id &&
      alltrue([for key, app in cloudflare_zero_trust_access_application.console :
        app.domain == (key == "owner" ? var.hostname : "${var.hostname}/${key}/*") &&
        one(app.destinations).uri == app.domain &&
        one(app.destinations).type == "public" &&
        one(app.policies).id == (key == "owner" ? cloudflare_zero_trust_access_policy.owner.id : key == "agent" ? cloudflare_zero_trust_access_policy.agent.id : cloudflare_zero_trust_access_policy.publisher.id)
      ]) &&
      cloudflare_zero_trust_access_application.console["owner"].http_only_cookie_attribute
    )
    error_message = "管理画面は本人だけに許可し、サービス用トークンの適用範囲を読み取り用と投稿用に分離してください。"
  }
}

run "separate_popularity_bucket" {
  command = plan

  assert {
    condition = (
      cloudflare_r2_bucket.popularity.account_id == var.account_id &&
      cloudflare_r2_bucket.popularity.name == "game-popularity-v1"
    )
    error_message = "人気度は配信先と同じアカウントの専用バケットに保存してください。"
  }
}
