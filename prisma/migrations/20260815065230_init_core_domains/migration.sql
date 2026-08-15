-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('DRAFT', 'SUBMITTED', 'KYC_REVIEW', 'DOCUMENT_REVIEW', 'CREDIT_ASSESSMENT', 'MANUAL_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'CONDITIONALLY_APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'OFFER_ACCEPTED', 'CONTRACT_SIGNED', 'DISBURSED');

-- CreateEnum
CREATE TYPE "application_party_role" AS ENUM ('PRIMARY_BORROWER', 'CO_BORROWER', 'GUARANTOR', 'SPOUSE_CONSENT');

-- CreateEnum
CREATE TYPE "risk_grade" AS ENUM ('A', 'B', 'C', 'D', 'E');

-- CreateEnum
CREATE TYPE "decision_outcome" AS ENUM ('APPROVE', 'DECLINE', 'REFER', 'CONDITIONAL_APPROVAL');

-- CreateEnum
CREATE TYPE "decision_source" AS ENUM ('AUTOMATED_POLICY', 'MANUAL', 'OVERRIDE');

-- CreateEnum
CREATE TYPE "condition_status" AS ENUM ('OPEN', 'SATISFIED', 'WAIVED', 'BREACHED');

-- CreateEnum
CREATE TYPE "approval_request_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'ESCALATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "approval_action_type" AS ENUM ('APPROVE', 'REJECT', 'RETURN', 'DELEGATE', 'COMMENT');

-- CreateEnum
CREATE TYPE "collateral_type" AS ENUM ('REAL_ESTATE', 'VEHICLE', 'MOTORCYCLE', 'DEPOSIT_HOLD_OUT', 'RECEIVABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "collateral_status" AS ENUM ('DECLARED', 'PENDING_VALUATION', 'VALUED', 'VERIFIED', 'PERFECTED', 'REJECTED', 'RELEASED');

-- CreateEnum
CREATE TYPE "property_type" AS ENUM ('RESIDENTIAL_LOT', 'HOUSE_AND_LOT', 'CONDOMINIUM', 'TOWNHOUSE', 'COMMERCIAL', 'AGRICULTURAL', 'INDUSTRIAL');

-- CreateEnum
CREATE TYPE "property_title_type" AS ENUM ('TRANSFER_CERTIFICATE_OF_TITLE', 'CONDOMINIUM_CERTIFICATE_OF_TITLE', 'ORIGINAL_CERTIFICATE_OF_TITLE', 'TAX_DECLARATION', 'CONTRACT_TO_SELL');

-- CreateEnum
CREATE TYPE "vehicle_condition" AS ENUM ('BRAND_NEW', 'USED', 'REPOSSESSED');

-- CreateEnum
CREATE TYPE "valuation_method" AS ENUM ('DEALER_QUOTATION', 'INTERNAL_APPRAISAL', 'ACCREDITED_APPRAISER', 'MARKET_COMPARISON', 'REFERENCE_TABLE');

-- CreateEnum
CREATE TYPE "insurance_type" AS ENUM ('COMPREHENSIVE_MOTOR', 'COMPULSORY_THIRD_PARTY', 'FIRE_AND_ALLIED_PERILS', 'MORTGAGE_REDEMPTION', 'CREDIT_LIFE');

-- CreateEnum
CREATE TYPE "customer_status" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "civil_status" AS ENUM ('SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED', 'DIVORCED');

-- CreateEnum
CREATE TYPE "gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED');

-- CreateEnum
CREATE TYPE "address_type" AS ENUM ('PERMANENT', 'PRESENT', 'WORK', 'BILLING', 'PROPERTY');

-- CreateEnum
CREATE TYPE "residence_ownership" AS ENUM ('OWNED', 'OWNED_MORTGAGED', 'RENTED', 'LIVING_WITH_RELATIVES', 'COMPANY_PROVIDED', 'OTHER');

-- CreateEnum
CREATE TYPE "employment_type" AS ENUM ('REGULAR', 'PROBATIONARY', 'CONTRACTUAL', 'PROJECT_BASED', 'PART_TIME', 'SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCE', 'OVERSEAS_WORKER', 'RETIRED', 'UNEMPLOYED');

-- CreateEnum
CREATE TYPE "income_type" AS ENUM ('BASIC_SALARY', 'ALLOWANCE', 'OVERTIME', 'COMMISSION', 'BONUS', 'THIRTEENTH_MONTH', 'BUSINESS_INCOME', 'RENTAL_INCOME', 'REMITTANCE', 'PENSION', 'INVESTMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "income_frequency" AS ENUM ('DAILY', 'WEEKLY', 'SEMI_MONTHLY', 'MONTHLY', 'QUARTERLY', 'ANNUALLY');

-- CreateEnum
CREATE TYPE "liability_type" AS ENUM ('CREDIT_CARD', 'PERSONAL_LOAN', 'SALARY_LOAN', 'HOUSING_LOAN', 'AUTO_LOAN', 'MOTORCYCLE_LOAN', 'APPLIANCE_LOAN', 'BUSINESS_LOAN', 'COOPERATIVE_LOAN', 'INFORMAL_LOAN', 'OTHER');

-- CreateEnum
CREATE TYPE "bank_account_type" AS ENUM ('SAVINGS', 'CHECKING', 'PAYROLL', 'EWALLET');

-- CreateEnum
CREATE TYPE "kyc_status" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "kyc_risk_rating" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'PROHIBITED');

-- CreateEnum
CREATE TYPE "kyc_check_type" AS ENUM ('IDENTITY_DOCUMENT', 'FACE_MATCH', 'LIVENESS', 'ADDRESS_VERIFICATION', 'SANCTIONS_SCREENING', 'PEP_SCREENING', 'ADVERSE_MEDIA', 'DUPLICATE_CUSTOMER');

-- CreateEnum
CREATE TYPE "kyc_check_outcome" AS ENUM ('PENDING', 'PASS', 'FAIL', 'REFER', 'SKIPPED');

-- CreateEnum
CREATE TYPE "identity_document_type" AS ENUM ('PASSPORT', 'DRIVERS_LICENSE', 'NATIONAL_ID', 'UMID', 'SSS_ID', 'GSIS_ID', 'PHILHEALTH_ID', 'TIN_ID', 'POSTAL_ID', 'VOTERS_ID', 'SENIOR_CITIZEN_ID', 'PRC_ID', 'OTHER');

-- CreateEnum
CREATE TYPE "consent_type" AS ENUM ('PRIVACY_POLICY', 'TERMS_OF_SERVICE', 'CREDIT_BUREAU_INQUIRY', 'DATA_SHARING', 'MARKETING', 'ELECTRONIC_SIGNATURE', 'AUTO_DEBIT_AUTHORITY');

-- CreateEnum
CREATE TYPE "document_type" AS ENUM ('GOVERNMENT_ID', 'SECONDARY_ID', 'PROOF_OF_ADDRESS', 'SELFIE', 'SIGNATURE_SPECIMEN', 'PAYSLIP', 'CERTIFICATE_OF_EMPLOYMENT', 'EMPLOYMENT_CONTRACT', 'BANK_STATEMENT', 'INCOME_TAX_RETURN', 'BIR_2316', 'AUDITED_FINANCIAL_STATEMENT', 'BUSINESS_PERMIT', 'DTI_SEC_REGISTRATION', 'MARRIAGE_CERTIFICATE', 'BIRTH_CERTIFICATE', 'TRANSFER_CERTIFICATE_OF_TITLE', 'TAX_DECLARATION', 'REAL_PROPERTY_TAX_RECEIPT', 'LOT_PLAN', 'VICINITY_MAP', 'APPRAISAL_REPORT', 'CONTRACT_TO_SELL', 'DEED_OF_ABSOLUTE_SALE', 'BUILDING_PERMIT', 'OCCUPANCY_PERMIT', 'DEALER_QUOTATION', 'VEHICLE_INVOICE', 'CERTIFICATE_OF_REGISTRATION', 'OFFICIAL_RECEIPT', 'DEED_OF_SALE_VEHICLE', 'CHATTEL_MORTGAGE', 'VEHICLE_INSPECTION_REPORT', 'INSURANCE_POLICY', 'LEGAL_OPINION', 'SPECIAL_POWER_OF_ATTORNEY', 'BOARD_RESOLUTION', 'LOAN_CONTRACT', 'PROMISSORY_NOTE', 'DISCLOSURE_STATEMENT', 'AMORTIZATION_SCHEDULE', 'AUTO_DEBIT_AUTHORITY', 'DISBURSEMENT_VOUCHER', 'OTHER');

-- CreateEnum
CREATE TYPE "document_status" AS ENUM ('PENDING_UPLOAD', 'UPLOADED', 'PROCESSING', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED', 'REPLACED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "staff_status" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED');

-- CreateEnum
CREATE TYPE "outbox_status" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED', 'DEAD_LETTER');

-- CreateEnum
CREATE TYPE "notification_channel" AS ENUM ('EMAIL', 'SMS', 'PUSH', 'IN_APP');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'FAILED', 'SUPPRESSED');

-- CreateEnum
CREATE TYPE "loan_product_category" AS ENUM ('PERSONAL', 'SALARY', 'HOUSING', 'AUTO', 'MOTORCYCLE');

-- CreateEnum
CREATE TYPE "interest_method" AS ENUM ('REDUCING_BALANCE', 'FLAT', 'DISCOUNTED', 'SIMPLE_ACTUAL_365');

-- CreateEnum
CREATE TYPE "repayment_frequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'SEMI_MONTHLY', 'MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "day_count_convention" AS ENUM ('ACTUAL_365', 'ACTUAL_360', 'THIRTY_360');

-- CreateEnum
CREATE TYPE "product_version_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "fee_type" AS ENUM ('PROCESSING', 'SERVICE', 'DOCUMENTARY_STAMP', 'NOTARIAL', 'APPRAISAL', 'INSURANCE', 'CREDIT_INVESTIGATION', 'REGISTRATION', 'CHATTEL_MORTGAGE', 'TITLE_TRANSFER', 'DISBURSEMENT', 'LATE_PAYMENT', 'PREPAYMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "fee_calculation" AS ENUM ('FIXED', 'PERCENTAGE_OF_PRINCIPAL', 'PERCENTAGE_OF_COLLATERAL_VALUE', 'PERCENTAGE_OF_INSTALMENT', 'TIERED');

-- CreateEnum
CREATE TYPE "fee_timing" AS ENUM ('DEDUCTED_FROM_PROCEEDS', 'CAPITALISED', 'PAID_UPFRONT', 'AMORTISED', 'ON_EVENT');

-- CreateEnum
CREATE TYPE "eligibility_rule_effect" AS ENUM ('BLOCK_SUBMISSION', 'DECLINE', 'REFER', 'CONDITION', 'WARN');

-- CreateTable
CREATE TABLE "loan_application" (
    "id" TEXT NOT NULL,
    "applicationNumber" TEXT NOT NULL,
    "status" "application_status" NOT NULL DEFAULT 'DRAFT',
    "productVersionId" TEXT NOT NULL,
    "branchId" TEXT,
    "assignedToStaffId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "requestedAmount" DECIMAL(20,4) NOT NULL,
    "requestedTermMonths" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "purpose" TEXT,
    "purposeCategory" TEXT,
    "approvedAmount" DECIMAL(20,4),
    "approvedTermMonths" INTEGER,
    "approvedAnnualRate" DECIMAL(9,6),
    "approvedInstalment" DECIMAL(20,4),
    "completedSteps" TEXT[],
    "currentStep" TEXT,
    "draftData" JSONB,
    "channel" TEXT NOT NULL DEFAULT 'CUSTOMER_PORTAL',
    "sourcePartnerId" TEXT,
    "referralCode" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "offerExpiresAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "disbursedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "rejectionReasonCode" TEXT,
    "cancellationReason" TEXT,
    "workflowId" TEXT,
    "workflowRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loan_application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_party" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "role" "application_party_role" NOT NULL,
    "liabilityShare" DECIMAL(9,6),
    "includeIncomeInAffordability" BOOLEAN NOT NULL DEFAULT true,
    "relationshipToPrimary" TEXT,
    "consentedAt" TIMESTAMP(3),
    "signedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "application_party_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_status_history" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "fromStatus" "application_status",
    "toStatus" "application_status" NOT NULL,
    "actorStaffId" TEXT,
    "actorCustomerId" TEXT,
    "actorSystem" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "correlationId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_assessment" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "grossMonthlyIncome" DECIMAL(20,4) NOT NULL,
    "recognisedMonthlyIncome" DECIMAL(20,4) NOT NULL,
    "statutoryDeductions" DECIMAL(20,4) NOT NULL,
    "netMonthlyIncome" DECIMAL(20,4) NOT NULL,
    "existingMonthlyObligations" DECIMAL(20,4) NOT NULL,
    "proposedInstalment" DECIMAL(20,4) NOT NULL,
    "totalMonthlyObligations" DECIMAL(20,4) NOT NULL,
    "disposableIncome" DECIMAL(20,4) NOT NULL,
    "debtToIncomeRatio" DECIMAL(9,6) NOT NULL,
    "loanToValueRatio" DECIMAL(9,6),
    "debtServiceCoverage" DECIMAL(9,6),
    "existingExposure" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "internalScore" INTEGER,
    "bureauScore" INTEGER,
    "bureauName" TEXT,
    "bureauReportRef" TEXT,
    "riskGrade" "risk_grade",
    "modelName" TEXT,
    "modelVersion" TEXT,
    "modelScore" DECIMAL(9,6),
    "modelExplanation" JSONB,
    "affordableAmount" DECIMAL(20,4),
    "affordableInstalment" DECIMAL(20,4),
    "inputSnapshot" JSONB NOT NULL,
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calculatedBy" TEXT,
    "engineVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decision_record" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "creditAssessmentId" TEXT,
    "outcome" "decision_outcome" NOT NULL,
    "source" "decision_source" NOT NULL,
    "reasonCode" TEXT,
    "reasonText" TEXT,
    "policyVersionId" TEXT,
    "productVersionId" TEXT,
    "engineVersion" TEXT NOT NULL,
    "rulesEvaluated" JSONB NOT NULL,
    "inputSnapshot" JSONB NOT NULL,
    "outputSnapshot" JSONB NOT NULL,
    "decidedByStaffId" TEXT,
    "decidedBySystem" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "overridesDecisionId" TEXT,
    "overrideReason" TEXT,
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decision_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_condition" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "decisionId" TEXT,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "condition_status" NOT NULL DEFAULT 'OPEN',
    "blocksDisbursement" BOOLEAN NOT NULL DEFAULT true,
    "dueDate" TIMESTAMP(3),
    "satisfiedAt" TIMESTAMP(3),
    "satisfiedByStaffId" TEXT,
    "satisfactionNote" TEXT,
    "waivedAt" TIMESTAMP(3),
    "waivedByStaffId" TEXT,
    "waiverReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_condition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_request" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "status" "approval_request_status" NOT NULL DEFAULT 'PENDING',
    "requiredRoleCode" TEXT NOT NULL,
    "matrixCode" TEXT,
    "requiredApprovals" INTEGER NOT NULL DEFAULT 1,
    "receivedApprovals" INTEGER NOT NULL DEFAULT 0,
    "amountAtRequest" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "riskGradeAtRequest" "risk_grade",
    "dueAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_action" (
    "id" TEXT NOT NULL,
    "approvalRequestId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "type" "approval_action_type" NOT NULL,
    "actorRoleCode" TEXT NOT NULL,
    "comment" TEXT,
    "amendedAmount" DECIMAL(20,4),
    "amendedTermMonths" INTEGER,
    "amendedRate" DECIMAL(9,6),
    "ipAddress" TEXT,
    "actedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collateral" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "type" "collateral_type" NOT NULL,
    "status" "collateral_status" NOT NULL DEFAULT 'DECLARED',
    "description" TEXT,
    "declaredValue" DECIMAL(20,4) NOT NULL,
    "appraisedValue" DECIMAL(20,4),
    "acceptedValue" DECIMAL(20,4),
    "currency" CHAR(3) NOT NULL,
    "hasExistingLien" BOOLEAN NOT NULL DEFAULT false,
    "existingLienHolder" TEXT,
    "existingLienAmount" DECIMAL(20,4),
    "perfectionReference" TEXT,
    "perfectedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collateral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_collateral" (
    "id" TEXT NOT NULL,
    "collateralId" TEXT NOT NULL,
    "propertyType" "property_type" NOT NULL,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "barangay" TEXT,
    "city" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postalCode" TEXT,
    "countryCode" CHAR(2) NOT NULL DEFAULT 'PH',
    "lotAreaSqm" DECIMAL(14,4),
    "floorAreaSqm" DECIMAL(14,4),
    "yearBuilt" INTEGER,
    "titleType" "property_title_type",
    "titleNumber" TEXT,
    "registryOffice" TEXT,
    "registeredOwner" TEXT,
    "taxDeclarationNumber" TEXT,
    "titleVerifiedAt" TIMESTAMP(3),
    "titleVerifiedByStaffId" TEXT,
    "titleVerificationNote" TEXT,
    "legalReviewCompletedAt" TIMESTAMP(3),
    "legalReviewOpinion" TEXT,
    "developerName" TEXT,
    "projectName" TEXT,
    "isUnderConstruction" BOOLEAN NOT NULL DEFAULT false,
    "constructionProgressPercent" DECIMAL(9,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_collateral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_collateral" (
    "id" TEXT NOT NULL,
    "collateralId" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "variant" TEXT,
    "yearModel" INTEGER NOT NULL,
    "condition" "vehicle_condition" NOT NULL DEFAULT 'BRAND_NEW',
    "colour" TEXT,
    "bodyType" TEXT,
    "fuelType" TEXT,
    "transmission" TEXT,
    "engineDisplacementCc" INTEGER,
    "chassisNumber" TEXT,
    "engineNumber" TEXT,
    "plateNumber" TEXT,
    "crNumber" TEXT,
    "orNumber" TEXT,
    "mileageKm" INTEGER,
    "dealerName" TEXT,
    "dealerBranch" TEXT,
    "dealerContactNo" TEXT,
    "quotationReference" TEXT,
    "quotationDate" DATE,
    "unitPrice" DECIMAL(20,4) NOT NULL,
    "additionalCharges" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "downPayment" DECIMAL(20,4) NOT NULL,
    "chattelMortgageExecutedAt" TIMESTAMP(3),
    "chattelRegistrationNumber" TEXT,
    "chattelRegisteredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_collateral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collateral_valuation" (
    "id" TEXT NOT NULL,
    "collateralId" TEXT NOT NULL,
    "method" "valuation_method" NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "forcedSaleValue" DECIMAL(20,4),
    "appraiserName" TEXT,
    "appraiserLicense" TEXT,
    "appraisalFirm" TEXT,
    "valuationDate" DATE NOT NULL,
    "validUntil" DATE,
    "reportDocumentId" TEXT,
    "notes" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collateral_valuation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "insurance_policy" (
    "id" TEXT NOT NULL,
    "collateralId" TEXT,
    "type" "insurance_type" NOT NULL,
    "provider" TEXT NOT NULL,
    "policyNumber" TEXT,
    "coverageAmount" DECIMAL(20,4) NOT NULL,
    "premiumAmount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "lenderIsBeneficiary" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE NOT NULL,
    "isFinanced" BOOLEAN NOT NULL DEFAULT false,
    "documentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "insurance_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer" (
    "id" TEXT NOT NULL,
    "customerNumber" TEXT NOT NULL,
    "status" "customer_status" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "firstName" TEXT NOT NULL,
    "middleName" TEXT,
    "lastName" TEXT NOT NULL,
    "suffix" TEXT,
    "dateOfBirth" DATE NOT NULL,
    "placeOfBirth" TEXT,
    "gender" "gender" NOT NULL DEFAULT 'UNDISCLOSED',
    "civilStatus" "civil_status" NOT NULL DEFAULT 'SINGLE',
    "nationality" CHAR(2) NOT NULL DEFAULT 'PH',
    "motherMaidenName" TEXT,
    "email" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMP(3),
    "mobileNumber" TEXT NOT NULL,
    "mobileVerifiedAt" TIMESTAMP(3),
    "passwordHash" TEXT,
    "passwordUpdatedAt" TIMESTAMP(3),
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "mfaEnrolledAt" TIMESTAMP(3),
    "mfaSecretCiphertext" TEXT,
    "kycStatus" "kyc_status" NOT NULL DEFAULT 'NOT_STARTED',
    "kycVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_session" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceId" TEXT,
    "mfaSatisfiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "customer_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_address" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "address_type" NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT,
    "barangay" TEXT,
    "city" TEXT NOT NULL,
    "province" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "countryCode" CHAR(2) NOT NULL DEFAULT 'PH',
    "ownership" "residence_ownership",
    "yearsAtAddress" INTEGER,
    "monthsAtAddress" INTEGER,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "customer_address_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employment" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "employerName" TEXT NOT NULL,
    "employerTin" TEXT,
    "industry" TEXT,
    "position" TEXT,
    "department" TEXT,
    "employmentType" "employment_type" NOT NULL,
    "employeeNumber" TEXT,
    "payrollBankName" TEXT,
    "payrollCutOff" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "employerAddressLine1" TEXT,
    "employerCity" TEXT,
    "employerProvince" TEXT,
    "employerContactNo" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verificationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "employment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "income_source" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "employmentId" TEXT,
    "type" "income_type" NOT NULL,
    "frequency" "income_frequency" NOT NULL,
    "grossAmount" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "deductionsAmount" DECIMAL(20,4) NOT NULL DEFAULT 0,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "verificationSource" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "income_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "liability" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "liability_type" NOT NULL,
    "creditorName" TEXT NOT NULL,
    "accountNumberCiphertext" TEXT,
    "encryptionKeyVersion" INTEGER,
    "originalAmount" DECIMAL(20,4),
    "outstandingBalance" DECIMAL(20,4) NOT NULL,
    "monthlyPayment" DECIMAL(20,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "remainingTermMonths" INTEGER,
    "maturityDate" DATE,
    "isDeclaredByCustomer" BOOLEAN NOT NULL DEFAULT true,
    "isBureauReported" BOOLEAN NOT NULL DEFAULT false,
    "isIncludedInDti" BOOLEAN NOT NULL DEFAULT true,
    "exclusionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "liability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_account" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "bankCode" TEXT,
    "branchName" TEXT,
    "type" "bank_account_type" NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountNumberCiphertext" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL,
    "accountNumberLast4" CHAR(4) NOT NULL,
    "accountNumberFingerprint" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "verificationMethod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "bank_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dependent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "dateOfBirth" DATE,
    "isFinanciallyDependent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "dependent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kyc_case" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" "kyc_status" NOT NULL DEFAULT 'IN_PROGRESS',
    "riskRating" "kyc_risk_rating",
    "caseType" TEXT NOT NULL,
    "reviewedByStaffId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "rejectionReason" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kyc_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kyc_check" (
    "id" TEXT NOT NULL,
    "kycCaseId" TEXT NOT NULL,
    "type" "kyc_check_type" NOT NULL,
    "outcome" "kyc_check_outcome" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "providerRef" TEXT,
    "providerResponse" JSONB,
    "score" DECIMAL(9,6),
    "failureReason" TEXT,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "kyc_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity_document" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "identity_document_type" NOT NULL,
    "documentNumberCiphertext" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL,
    "documentNumberFingerprint" TEXT NOT NULL,
    "documentNumberLast4" CHAR(4),
    "issuingCountry" CHAR(2) NOT NULL DEFAULT 'PH',
    "issuedAt" DATE,
    "expiresAt" DATE,
    "documentId" TEXT,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "identity_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" "consent_type" NOT NULL,
    "documentVersion" TEXT NOT NULL,
    "documentHash" TEXT NOT NULL,
    "isGranted" BOOLEAN NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "channel" TEXT,
    "loanApplicationId" TEXT,

    CONSTRAINT "consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document" (
    "id" TEXT NOT NULL,
    "type" "document_type" NOT NULL,
    "status" "document_status" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "applicationId" TEXT,
    "customerId" TEXT,
    "collateralId" TEXT,
    "requirementId" TEXT,
    "currentVersionNumber" INTEGER NOT NULL DEFAULT 1,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "storageBucket" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageVersionId" TEXT,
    "virusScanStatus" TEXT DEFAULT 'PENDING',
    "virusScannedAt" TIMESTAMP(3),
    "ocrCompletedAt" TIMESTAMP(3),
    "ocrText" TEXT,
    "extractedData" JSONB,
    "classificationConfidence" DECIMAL(9,6),
    "reviewedByStaffId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "rejectionReason" TEXT,
    "rejectionCode" TEXT,
    "documentDate" DATE,
    "expiresAt" DATE,
    "uploadedByStaffId" TEXT,
    "uploadedByCustomerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_version" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "storageBucket" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageVersionId" TEXT,
    "status" "document_status" NOT NULL DEFAULT 'UPLOADED',
    "rejectionReason" TEXT,
    "uploadedByStaffId" TEXT,
    "uploadedByCustomerId" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT,

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branch" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "city" TEXT,
    "province" TEXT,
    "postalCode" TEXT,
    "countryCode" CHAR(2) NOT NULL DEFAULT 'PH',
    "parentBranchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "branch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_user" (
    "id" TEXT NOT NULL,
    "employeeNo" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "status" "staff_status" NOT NULL DEFAULT 'INVITED',
    "oidcSubject" TEXT,
    "passwordHash" TEXT,
    "passwordUpdatedAt" TIMESTAMP(3),
    "mfaEnrolledAt" TIMESTAMP(3),
    "mfaSecretCiphertext" TEXT,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "branchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "staff_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permission" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permission_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "staff_role_assignment" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "scopeBranchId" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "grantedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_role_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_session" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "deviceId" TEXT,
    "mfaSatisfiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "staff_session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "actorRole" TEXT,
    "onBehalfOfCustomerId" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "channel" TEXT,
    "sessionId" TEXT,
    "beforeState" JSONB,
    "afterState" JSONB,
    "changedFields" TEXT[],
    "reason" TEXT,
    "correlationId" TEXT,
    "requestId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_event" (
    "id" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "eventVersion" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "partitionKey" TEXT,
    "topic" TEXT NOT NULL,
    "status" "outbox_status" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMP(3),
    "correlationId" TEXT,
    "causationId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_key" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "requestFingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "responseStatusCode" INTEGER,
    "responseBody" JSONB,
    "lockedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "idempotency_key_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_template" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en-PH',
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "variables" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" TEXT NOT NULL,
    "channel" "notification_channel" NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'QUEUED',
    "recipientCustomerId" TEXT,
    "recipientStaffId" TEXT,
    "recipientAddress" TEXT NOT NULL,
    "templateCode" TEXT,
    "templateVersion" INTEGER,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "relatedEntityType" TEXT,
    "relatedEntityId" TEXT,
    "provider" TEXT,
    "providerMessageId" TEXT,
    "providerResponse" JSONB,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_product" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "loan_product_category" NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "loan_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_product_version" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" "product_version_status" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "currency" CHAR(3) NOT NULL,
    "minAmount" DECIMAL(20,4) NOT NULL,
    "maxAmount" DECIMAL(20,4) NOT NULL,
    "amountStep" DECIMAL(20,4) NOT NULL DEFAULT 1,
    "minTermMonths" INTEGER NOT NULL,
    "maxTermMonths" INTEGER NOT NULL,
    "allowedTermMonths" INTEGER[],
    "interestMethod" "interest_method" NOT NULL,
    "repaymentFrequency" "repayment_frequency" NOT NULL DEFAULT 'MONTHLY',
    "dayCountConvention" "day_count_convention" NOT NULL DEFAULT 'ACTUAL_365',
    "baseAnnualRate" DECIMAL(9,6) NOT NULL,
    "minAnnualRate" DECIMAL(9,6),
    "maxAnnualRate" DECIMAL(9,6),
    "riskPricingAdjustments" JSONB,
    "minAge" INTEGER NOT NULL DEFAULT 21,
    "maxAgeAtMaturity" INTEGER NOT NULL DEFAULT 65,
    "minMonthlyGrossIncome" DECIMAL(20,4) NOT NULL,
    "minEmploymentMonths" INTEGER NOT NULL DEFAULT 0,
    "minBusinessYears" INTEGER,
    "maxDebtToIncomeRatio" DECIMAL(9,6) NOT NULL,
    "maxLoanToValueRatio" DECIMAL(9,6),
    "minCreditScore" INTEGER,
    "requiresCollateral" BOOLEAN NOT NULL DEFAULT false,
    "requiresGuarantor" BOOLEAN NOT NULL DEFAULT false,
    "allowsCoBorrower" BOOLEAN NOT NULL DEFAULT true,
    "maxCoBorrowers" INTEGER NOT NULL DEFAULT 1,
    "excludedNationalities" TEXT[],
    "allowsTrancheDisbursement" BOOLEAN NOT NULL DEFAULT false,
    "disburseToDealer" BOOLEAN NOT NULL DEFAULT false,
    "firstPaymentOffsetDays" INTEGER NOT NULL DEFAULT 30,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 0,
    "allowsEarlySettlement" BOOLEAN NOT NULL DEFAULT true,
    "latePenaltyRate" DECIMAL(9,6),
    "latePenaltyGraceDays" INTEGER NOT NULL DEFAULT 0,
    "prepaymentPenaltyRate" DECIMAL(9,6),
    "metadata" JSONB,
    "createdByStaffId" TEXT,
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "changeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loan_product_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_fee" (
    "id" TEXT NOT NULL,
    "productVersionId" TEXT NOT NULL,
    "type" "fee_type" NOT NULL,
    "name" TEXT NOT NULL,
    "calculation" "fee_calculation" NOT NULL,
    "timing" "fee_timing" NOT NULL,
    "amount" DECIMAL(20,4),
    "rate" DECIMAL(9,6),
    "minAmount" DECIMAL(20,4),
    "maxAmount" DECIMAL(20,4),
    "tiers" JSONB,
    "isRefundable" BOOLEAN NOT NULL DEFAULT false,
    "isTaxable" BOOLEAN NOT NULL DEFAULT true,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_fee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_document_requirement" (
    "id" TEXT NOT NULL,
    "productVersionId" TEXT NOT NULL,
    "documentType" "document_type" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isMandatory" BOOLEAN NOT NULL DEFAULT true,
    "appliesToPartyRole" "application_party_role",
    "conditionExpression" JSONB,
    "maxAgeDays" INTEGER,
    "minCount" INTEGER NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_document_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_eligibility_rule" (
    "id" TEXT NOT NULL,
    "productVersionId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "expression" JSONB NOT NULL,
    "effect" "eligibility_rule_effect" NOT NULL,
    "failureMessage" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_eligibility_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_matrix" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productId" TEXT,
    "branchId" TEXT,
    "riskGrade" TEXT,
    "minAmount" DECIMAL(20,4) NOT NULL,
    "maxAmount" DECIMAL(20,4),
    "currency" CHAR(3) NOT NULL,
    "requiredRoleCode" TEXT NOT NULL,
    "stepNumber" INTEGER NOT NULL,
    "requiredApprovals" INTEGER NOT NULL DEFAULT 1,
    "allowsSelfApproval" BOOLEAN NOT NULL DEFAULT false,
    "escalationHours" INTEGER,
    "escalationRoleCode" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_matrix_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_version" (
    "id" TEXT NOT NULL,
    "policyType" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdByStaffId" TEXT,
    "approvedByStaffId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "changeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loan_application_applicationNumber_key" ON "loan_application"("applicationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "loan_application_workflowId_key" ON "loan_application"("workflowId");

-- CreateIndex
CREATE INDEX "loan_application_status_createdAt_idx" ON "loan_application"("status", "createdAt");

-- CreateIndex
CREATE INDEX "loan_application_productVersionId_idx" ON "loan_application"("productVersionId");

-- CreateIndex
CREATE INDEX "loan_application_branchId_status_idx" ON "loan_application"("branchId", "status");

-- CreateIndex
CREATE INDEX "loan_application_assignedToStaffId_status_idx" ON "loan_application"("assignedToStaffId", "status");

-- CreateIndex
CREATE INDEX "loan_application_submittedAt_idx" ON "loan_application"("submittedAt");

-- CreateIndex
CREATE INDEX "application_party_customerId_idx" ON "application_party"("customerId");

-- CreateIndex
CREATE INDEX "application_party_applicationId_role_idx" ON "application_party"("applicationId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "application_party_applicationId_customerId_role_key" ON "application_party"("applicationId", "customerId", "role");

-- CreateIndex
CREATE INDEX "application_status_history_applicationId_occurredAt_idx" ON "application_status_history"("applicationId", "occurredAt");

-- CreateIndex
CREATE INDEX "application_status_history_toStatus_occurredAt_idx" ON "application_status_history"("toStatus", "occurredAt");

-- CreateIndex
CREATE INDEX "credit_assessment_applicationId_calculatedAt_idx" ON "credit_assessment"("applicationId", "calculatedAt");

-- CreateIndex
CREATE INDEX "credit_assessment_riskGrade_idx" ON "credit_assessment"("riskGrade");

-- CreateIndex
CREATE UNIQUE INDEX "credit_assessment_applicationId_sequenceNumber_key" ON "credit_assessment"("applicationId", "sequenceNumber");

-- CreateIndex
CREATE INDEX "decision_record_applicationId_decidedAt_idx" ON "decision_record"("applicationId", "decidedAt");

-- CreateIndex
CREATE INDEX "decision_record_outcome_decidedAt_idx" ON "decision_record"("outcome", "decidedAt");

-- CreateIndex
CREATE INDEX "decision_record_source_idx" ON "decision_record"("source");

-- CreateIndex
CREATE INDEX "approval_condition_applicationId_status_idx" ON "approval_condition"("applicationId", "status");

-- CreateIndex
CREATE INDEX "approval_request_status_dueAt_idx" ON "approval_request"("status", "dueAt");

-- CreateIndex
CREATE INDEX "approval_request_requiredRoleCode_status_idx" ON "approval_request"("requiredRoleCode", "status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_request_applicationId_stepNumber_key" ON "approval_request"("applicationId", "stepNumber");

-- CreateIndex
CREATE INDEX "approval_action_approvalRequestId_actedAt_idx" ON "approval_action"("approvalRequestId", "actedAt");

-- CreateIndex
CREATE INDEX "approval_action_staffId_actedAt_idx" ON "approval_action"("staffId", "actedAt");

-- CreateIndex
CREATE INDEX "collateral_applicationId_type_idx" ON "collateral"("applicationId", "type");

-- CreateIndex
CREATE INDEX "collateral_status_idx" ON "collateral"("status");

-- CreateIndex
CREATE UNIQUE INDEX "property_collateral_collateralId_key" ON "property_collateral"("collateralId");

-- CreateIndex
CREATE INDEX "property_collateral_city_province_idx" ON "property_collateral"("city", "province");

-- CreateIndex
CREATE INDEX "property_collateral_titleNumber_idx" ON "property_collateral"("titleNumber");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_collateral_collateralId_key" ON "vehicle_collateral"("collateralId");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_collateral_chassisNumber_key" ON "vehicle_collateral"("chassisNumber");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_collateral_engineNumber_key" ON "vehicle_collateral"("engineNumber");

-- CreateIndex
CREATE INDEX "vehicle_collateral_make_model_yearModel_idx" ON "vehicle_collateral"("make", "model", "yearModel");

-- CreateIndex
CREATE INDEX "collateral_valuation_collateralId_isCurrent_idx" ON "collateral_valuation"("collateralId", "isCurrent");

-- CreateIndex
CREATE INDEX "collateral_valuation_collateralId_valuationDate_idx" ON "collateral_valuation"("collateralId", "valuationDate");

-- CreateIndex
CREATE INDEX "insurance_policy_collateralId_type_idx" ON "insurance_policy"("collateralId", "type");

-- CreateIndex
CREATE INDEX "insurance_policy_effectiveTo_idx" ON "insurance_policy"("effectiveTo");

-- CreateIndex
CREATE UNIQUE INDEX "customer_customerNumber_key" ON "customer"("customerNumber");

-- CreateIndex
CREATE UNIQUE INDEX "customer_email_key" ON "customer"("email");

-- CreateIndex
CREATE UNIQUE INDEX "customer_mobileNumber_key" ON "customer"("mobileNumber");

-- CreateIndex
CREATE INDEX "customer_status_idx" ON "customer"("status");

-- CreateIndex
CREATE INDEX "customer_kycStatus_idx" ON "customer"("kycStatus");

-- CreateIndex
CREATE INDEX "customer_lastName_firstName_idx" ON "customer"("lastName", "firstName");

-- CreateIndex
CREATE INDEX "customer_dateOfBirth_idx" ON "customer"("dateOfBirth");

-- CreateIndex
CREATE UNIQUE INDEX "customer_session_tokenHash_key" ON "customer_session"("tokenHash");

-- CreateIndex
CREATE INDEX "customer_session_customerId_revokedAt_idx" ON "customer_session"("customerId", "revokedAt");

-- CreateIndex
CREATE INDEX "customer_session_expiresAt_idx" ON "customer_session"("expiresAt");

-- CreateIndex
CREATE INDEX "customer_address_customerId_type_idx" ON "customer_address"("customerId", "type");

-- CreateIndex
CREATE INDEX "customer_address_city_province_idx" ON "customer_address"("city", "province");

-- CreateIndex
CREATE INDEX "employment_customerId_isCurrent_idx" ON "employment"("customerId", "isCurrent");

-- CreateIndex
CREATE INDEX "employment_employerName_idx" ON "employment"("employerName");

-- CreateIndex
CREATE INDEX "income_source_customerId_isVerified_idx" ON "income_source"("customerId", "isVerified");

-- CreateIndex
CREATE INDEX "income_source_employmentId_idx" ON "income_source"("employmentId");

-- CreateIndex
CREATE INDEX "liability_customerId_isIncludedInDti_idx" ON "liability"("customerId", "isIncludedInDti");

-- CreateIndex
CREATE INDEX "bank_account_customerId_isPrimary_idx" ON "bank_account"("customerId", "isPrimary");

-- CreateIndex
CREATE UNIQUE INDEX "bank_account_customerId_accountNumberFingerprint_key" ON "bank_account"("customerId", "accountNumberFingerprint");

-- CreateIndex
CREATE INDEX "dependent_customerId_idx" ON "dependent"("customerId");

-- CreateIndex
CREATE INDEX "kyc_case_customerId_status_idx" ON "kyc_case"("customerId", "status");

-- CreateIndex
CREATE INDEX "kyc_case_status_expiresAt_idx" ON "kyc_case"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "kyc_check_kycCaseId_type_idx" ON "kyc_check"("kycCaseId", "type");

-- CreateIndex
CREATE INDEX "kyc_check_outcome_idx" ON "kyc_check"("outcome");

-- CreateIndex
CREATE UNIQUE INDEX "identity_document_documentId_key" ON "identity_document"("documentId");

-- CreateIndex
CREATE INDEX "identity_document_customerId_type_idx" ON "identity_document"("customerId", "type");

-- CreateIndex
CREATE INDEX "identity_document_documentNumberFingerprint_idx" ON "identity_document"("documentNumberFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "identity_document_type_documentNumberFingerprint_key" ON "identity_document"("type", "documentNumberFingerprint");

-- CreateIndex
CREATE INDEX "consent_customerId_type_grantedAt_idx" ON "consent"("customerId", "type", "grantedAt");

-- CreateIndex
CREATE INDEX "consent_loanApplicationId_idx" ON "consent"("loanApplicationId");

-- CreateIndex
CREATE INDEX "document_applicationId_type_status_idx" ON "document"("applicationId", "type", "status");

-- CreateIndex
CREATE INDEX "document_customerId_type_idx" ON "document"("customerId", "type");

-- CreateIndex
CREATE INDEX "document_collateralId_idx" ON "document"("collateralId");

-- CreateIndex
CREATE INDEX "document_status_createdAt_idx" ON "document"("status", "createdAt");

-- CreateIndex
CREATE INDEX "document_contentHash_idx" ON "document"("contentHash");

-- CreateIndex
CREATE INDEX "document_version_documentId_uploadedAt_idx" ON "document_version"("documentId", "uploadedAt");

-- CreateIndex
CREATE UNIQUE INDEX "document_version_documentId_versionNumber_key" ON "document_version"("documentId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "branch_code_key" ON "branch"("code");

-- CreateIndex
CREATE INDEX "branch_parentBranchId_idx" ON "branch"("parentBranchId");

-- CreateIndex
CREATE INDEX "branch_isActive_idx" ON "branch"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_employeeNo_key" ON "staff_user"("employeeNo");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_email_key" ON "staff_user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_oidcSubject_key" ON "staff_user"("oidcSubject");

-- CreateIndex
CREATE INDEX "staff_user_branchId_idx" ON "staff_user"("branchId");

-- CreateIndex
CREATE INDEX "staff_user_status_idx" ON "staff_user"("status");

-- CreateIndex
CREATE INDEX "staff_user_email_idx" ON "staff_user"("email");

-- CreateIndex
CREATE UNIQUE INDEX "role_code_key" ON "role"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permission_code_key" ON "permission"("code");

-- CreateIndex
CREATE INDEX "permission_resource_idx" ON "permission"("resource");

-- CreateIndex
CREATE UNIQUE INDEX "permission_resource_action_key" ON "permission"("resource", "action");

-- CreateIndex
CREATE INDEX "role_permission_permissionId_idx" ON "role_permission"("permissionId");

-- CreateIndex
CREATE INDEX "staff_role_assignment_roleId_idx" ON "staff_role_assignment"("roleId");

-- CreateIndex
CREATE INDEX "staff_role_assignment_staffId_effectiveFrom_effectiveTo_idx" ON "staff_role_assignment"("staffId", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE UNIQUE INDEX "staff_role_assignment_staffId_roleId_scopeBranchId_key" ON "staff_role_assignment"("staffId", "roleId", "scopeBranchId");

-- CreateIndex
CREATE UNIQUE INDEX "staff_session_tokenHash_key" ON "staff_session"("tokenHash");

-- CreateIndex
CREATE INDEX "staff_session_staffId_revokedAt_idx" ON "staff_session"("staffId", "revokedAt");

-- CreateIndex
CREATE INDEX "staff_session_expiresAt_idx" ON "staff_session"("expiresAt");

-- CreateIndex
CREATE INDEX "audit_log_entityType_entityId_occurredAt_idx" ON "audit_log"("entityType", "entityId", "occurredAt");

-- CreateIndex
CREATE INDEX "audit_log_actorId_occurredAt_idx" ON "audit_log"("actorId", "occurredAt");

-- CreateIndex
CREATE INDEX "audit_log_action_occurredAt_idx" ON "audit_log"("action", "occurredAt");

-- CreateIndex
CREATE INDEX "audit_log_correlationId_idx" ON "audit_log"("correlationId");

-- CreateIndex
CREATE INDEX "audit_log_occurredAt_idx" ON "audit_log"("occurredAt");

-- CreateIndex
CREATE INDEX "outbox_event_status_nextAttemptAt_idx" ON "outbox_event"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "outbox_event_aggregateType_aggregateId_idx" ON "outbox_event"("aggregateType", "aggregateId");

-- CreateIndex
CREATE INDEX "outbox_event_occurredAt_idx" ON "outbox_event"("occurredAt");

-- CreateIndex
CREATE INDEX "idempotency_key_expiresAt_idx" ON "idempotency_key"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_key_operation_ownerType_ownerId_key_key" ON "idempotency_key"("operation", "ownerType", "ownerId", "key");

-- CreateIndex
CREATE INDEX "notification_template_code_channel_isActive_idx" ON "notification_template"("code", "channel", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "notification_template_code_channel_locale_version_key" ON "notification_template"("code", "channel", "locale", "version");

-- CreateIndex
CREATE INDEX "notification_recipientCustomerId_createdAt_idx" ON "notification"("recipientCustomerId", "createdAt");

-- CreateIndex
CREATE INDEX "notification_recipientStaffId_readAt_idx" ON "notification"("recipientStaffId", "readAt");

-- CreateIndex
CREATE INDEX "notification_status_scheduledFor_idx" ON "notification"("status", "scheduledFor");

-- CreateIndex
CREATE INDEX "notification_relatedEntityType_relatedEntityId_idx" ON "notification"("relatedEntityType", "relatedEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "loan_product_code_key" ON "loan_product"("code");

-- CreateIndex
CREATE INDEX "loan_product_category_isActive_idx" ON "loan_product"("category", "isActive");

-- CreateIndex
CREATE INDEX "loan_product_version_productId_status_effectiveFrom_idx" ON "loan_product_version"("productId", "status", "effectiveFrom");

-- CreateIndex
CREATE INDEX "loan_product_version_status_idx" ON "loan_product_version"("status");

-- CreateIndex
CREATE UNIQUE INDEX "loan_product_version_productId_versionNumber_key" ON "loan_product_version"("productId", "versionNumber");

-- CreateIndex
CREATE INDEX "product_fee_productVersionId_type_idx" ON "product_fee"("productVersionId", "type");

-- CreateIndex
CREATE INDEX "product_document_requirement_productVersionId_isMandatory_idx" ON "product_document_requirement"("productVersionId", "isMandatory");

-- CreateIndex
CREATE INDEX "product_eligibility_rule_productVersionId_isActive_priority_idx" ON "product_eligibility_rule"("productVersionId", "isActive", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "product_eligibility_rule_productVersionId_code_key" ON "product_eligibility_rule"("productVersionId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "approval_matrix_code_key" ON "approval_matrix"("code");

-- CreateIndex
CREATE INDEX "approval_matrix_isActive_minAmount_maxAmount_idx" ON "approval_matrix"("isActive", "minAmount", "maxAmount");

-- CreateIndex
CREATE INDEX "approval_matrix_productId_idx" ON "approval_matrix"("productId");

-- CreateIndex
CREATE INDEX "approval_matrix_branchId_idx" ON "approval_matrix"("branchId");

-- CreateIndex
CREATE INDEX "policy_version_policyType_effectiveFrom_idx" ON "policy_version"("policyType", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "policy_version_policyType_versionNumber_key" ON "policy_version"("policyType", "versionNumber");

-- AddForeignKey
ALTER TABLE "loan_application" ADD CONSTRAINT "loan_application_productVersionId_fkey" FOREIGN KEY ("productVersionId") REFERENCES "loan_product_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_application" ADD CONSTRAINT "loan_application_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_application" ADD CONSTRAINT "loan_application_assignedToStaffId_fkey" FOREIGN KEY ("assignedToStaffId") REFERENCES "staff_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_party" ADD CONSTRAINT "application_party_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_party" ADD CONSTRAINT "application_party_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_assessment" ADD CONSTRAINT "credit_assessment_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decision_record" ADD CONSTRAINT "decision_record_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decision_record" ADD CONSTRAINT "decision_record_creditAssessmentId_fkey" FOREIGN KEY ("creditAssessmentId") REFERENCES "credit_assessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_condition" ADD CONSTRAINT "approval_condition_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_condition" ADD CONSTRAINT "approval_condition_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "decision_record"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_request" ADD CONSTRAINT "approval_request_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_action" ADD CONSTRAINT "approval_action_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "approval_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_action" ADD CONSTRAINT "approval_action_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collateral" ADD CONSTRAINT "collateral_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_collateral" ADD CONSTRAINT "property_collateral_collateralId_fkey" FOREIGN KEY ("collateralId") REFERENCES "collateral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_collateral" ADD CONSTRAINT "vehicle_collateral_collateralId_fkey" FOREIGN KEY ("collateralId") REFERENCES "collateral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collateral_valuation" ADD CONSTRAINT "collateral_valuation_collateralId_fkey" FOREIGN KEY ("collateralId") REFERENCES "collateral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "insurance_policy" ADD CONSTRAINT "insurance_policy_collateralId_fkey" FOREIGN KEY ("collateralId") REFERENCES "collateral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_session" ADD CONSTRAINT "customer_session_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_address" ADD CONSTRAINT "customer_address_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employment" ADD CONSTRAINT "employment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_source" ADD CONSTRAINT "income_source_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_source" ADD CONSTRAINT "income_source_employmentId_fkey" FOREIGN KEY ("employmentId") REFERENCES "employment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "liability" ADD CONSTRAINT "liability_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_account" ADD CONSTRAINT "bank_account_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dependent" ADD CONSTRAINT "dependent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_case" ADD CONSTRAINT "kyc_case_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_case" ADD CONSTRAINT "kyc_case_reviewedByStaffId_fkey" FOREIGN KEY ("reviewedByStaffId") REFERENCES "staff_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_check" ADD CONSTRAINT "kyc_check_kycCaseId_fkey" FOREIGN KEY ("kycCaseId") REFERENCES "kyc_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_document" ADD CONSTRAINT "identity_document_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity_document" ADD CONSTRAINT "identity_document_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent" ADD CONSTRAINT "consent_loanApplicationId_fkey" FOREIGN KEY ("loanApplicationId") REFERENCES "loan_application"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "loan_application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_collateralId_fkey" FOREIGN KEY ("collateralId") REFERENCES "collateral"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document" ADD CONSTRAINT "document_reviewedByStaffId_fkey" FOREIGN KEY ("reviewedByStaffId") REFERENCES "staff_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_version" ADD CONSTRAINT "document_version_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch" ADD CONSTRAINT "branch_parentBranchId_fkey" FOREIGN KEY ("parentBranchId") REFERENCES "branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_user" ADD CONSTRAINT "staff_user_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_role_assignment" ADD CONSTRAINT "staff_role_assignment_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_role_assignment" ADD CONSTRAINT "staff_role_assignment_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_session" ADD CONSTRAINT "staff_session_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_product_version" ADD CONSTRAINT "loan_product_version_productId_fkey" FOREIGN KEY ("productId") REFERENCES "loan_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_fee" ADD CONSTRAINT "product_fee_productVersionId_fkey" FOREIGN KEY ("productVersionId") REFERENCES "loan_product_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_document_requirement" ADD CONSTRAINT "product_document_requirement_productVersionId_fkey" FOREIGN KEY ("productVersionId") REFERENCES "loan_product_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_eligibility_rule" ADD CONSTRAINT "product_eligibility_rule_productVersionId_fkey" FOREIGN KEY ("productVersionId") REFERENCES "loan_product_version"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_matrix" ADD CONSTRAINT "approval_matrix_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
