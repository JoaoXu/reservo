# Platform subscriptions use a dedicated portal configuration on the platform
# Stripe account. Booking payments continue to use Connect independently.
variable "billing_portal_configuration" {
  type        = string
  default     = ""
  description = "Live Stripe customer portal configuration ID for Marca-me subscriptions."
  validation {
    condition     = var.billing_portal_configuration == "" || can(regex("^bpc_[A-Za-z0-9]+$", var.billing_portal_configuration))
    error_message = "Use a Stripe portal configuration ID beginning with bpc_."
  }
}

variable "billing_vat_mode" {
  type        = string
  default     = ""
  description = "Seller VAT regime for new subscriptions. Leave empty until verified."
}

variable "invoicexpress_sequence_id" {
  type        = number
  default     = 0
  description = "Invoice-receipt sequence ID, from InvoiceXpress v3 /invoice_receipts/new (not /sequences)."
}

variable "invoicexpress_credit_sequence_id" {
  type        = number
  default     = 0
  description = "Credit note sequence ID, from InvoiceXpress v3 /credit_notes/new (not /sequences)."
}

variable "invoicexpress_zero_tax_id" {
  type    = number
  default = 0
}

variable "billing_checkout_paused" {
  type        = bool
  default     = true
  description = "Block new checkout links without interrupting existing subscriptions and invoices."
}

variable "billing_automatic_issuance" {
  type        = bool
  default     = false
  description = "Allow finalization and sending. Otherwise prepare drafts for human review in InvoiceXpress."
}

variable "billing_enabled" {
  type        = bool
  default     = false
  description = "Enable subscription checkout and reminders after verifying live VAT treatment and fiscal invoicing."
  validation {
    condition = !var.billing_enabled || (
      var.billing_portal_configuration != "" && local.https &&
      var.billing_vat_mode == "pt_article_53" &&
      alltrue([for id in [var.invoicexpress_sequence_id, var.invoicexpress_credit_sequence_id, var.invoicexpress_zero_tax_id] : id > 0 && floor(id) == id]) &&
      var.invoicexpress_sequence_id != var.invoicexpress_credit_sequence_id &&
      alltrue([for field in [var.legal_name, var.legal_nif, var.legal_address, var.email_from] :
        !contains(["", "unset"], trimspace(field))
      ])
    )
    error_message = "Billing requires Article 53, different InvoiceXpress receipt and credit note sequence IDs, a tax ID, HTTPS, a dedicated Stripe portal, seller identity, tax number, address and sender email."
  }
}

variable "billing_webhook_staging" {
  type        = bool
  default     = false
  description = "Receive signed platform subscription events before launch, with checkout and invoicing off. Both billing secrets need a value first."
  validation {
    condition     = !(var.billing_webhook_staging && var.billing_enabled)
    error_message = "Set either billing_webhook_staging or billing_enabled, not both."
  }
  validation {
    condition = !var.billing_webhook_staging || (
      alltrue([for id in [var.invoicexpress_sequence_id, var.invoicexpress_credit_sequence_id, var.invoicexpress_zero_tax_id] : id > 0 && floor(id) == id]) &&
      var.invoicexpress_sequence_id != var.invoicexpress_credit_sequence_id
    )
    error_message = "Webhook staging requires InvoiceXpress receipt, credit note and tax IDs (positive whole numbers), with different receipt and credit note sequences."
  }
}

locals {
  # Fixed values: staging can never open checkout or call InvoiceXpress.
  billing_staging_env = var.billing_webhook_staging ? {
    INVOICEXPRESS_SEQUENCE_ID        = tostring(var.invoicexpress_sequence_id)
    INVOICEXPRESS_CREDIT_SEQUENCE_ID = tostring(var.invoicexpress_credit_sequence_id)
    INVOICEXPRESS_ZERO_TAX_ID        = tostring(var.invoicexpress_zero_tax_id)
    INVOICEXPRESS_MODE               = "off"
    BILLING_CHECKOUT_PAUSED          = "true"
    BILLING_ENABLED                  = "false"
  } : {}

  billing_live_env = var.billing_enabled ? {
    INVOICEXPRESS_SEQUENCE_ID           = tostring(var.invoicexpress_sequence_id)
    INVOICEXPRESS_CREDIT_SEQUENCE_ID    = tostring(var.invoicexpress_credit_sequence_id)
    INVOICEXPRESS_ZERO_TAX_ID           = tostring(var.invoicexpress_zero_tax_id)
    INVOICEXPRESS_MODE                  = var.billing_automatic_issuance ? "issue" : "review"
    BILLING_VAT_MODE                    = var.billing_vat_mode
    BILLING_CHECKOUT_PAUSED             = tostring(var.billing_checkout_paused)
    BILLING_ENABLED                     = "true"
    STRIPE_BILLING_PORTAL_CONFIGURATION = var.billing_portal_configuration
  } : {}

  # At most one is non-empty: the two switches are mutually exclusive.
  billing_env = merge(local.billing_staging_env, local.billing_live_env)
}
