export interface EnvironmentConfig {
  // AWS 설정
  account: string;
  region: string;

  // Bastion 설정
  bastionTestIps: string[];

  // Certificate 설정 (Required - 기존 인증서 ARN 필수)
  certificateArn: string;

  // Domain 설정
  domainName: string;
  subDomainApi: string;
  subDomainWorker: string;
  subDomainAdmin: string;
}

export interface ProcessEnv {
  AWS_ACCOUNT_ID?: string;
  AWS_REGION?: string;
  BASTION_TEST_IPS?: string;
  CERTIFICATE_ARN?: string;
  DOMAIN_NAME?: string;
  SUBDOMAIN_API?: string;
  SUBDOMAIN_WORKER?: string;
  SUBDOMAIN_ADMIN?: string;
}

// 환경변수 유효성 검사 및 변환
export function validateEnvironment(): EnvironmentConfig {
  const env = process.env as ProcessEnv;

  if (!env.AWS_ACCOUNT_ID) {
    throw new Error("AWS_ACCOUNT_ID environment variable is required");
  }

  if (!env.AWS_REGION) {
    throw new Error("AWS_REGION environment variable is required");
  }

  if (!env.BASTION_TEST_IPS) {
    throw new Error("BASTION_TEST_IPS environment variable is required");
  }

  if (!env.DOMAIN_NAME) {
    throw new Error("DOMAIN_NAME environment variable is required");
  }

  if (!env.SUBDOMAIN_API) {
    throw new Error("SUBDOMAIN_API environment variable is required");
  }

  if (!env.SUBDOMAIN_WORKER) {
    throw new Error("SUBDOMAIN_WORKER environment variable is required");
  }

  if (!env.SUBDOMAIN_ADMIN) {
    throw new Error("SUBDOMAIN_ADMIN environment variable is required");
  }

  if (!env.CERTIFICATE_ARN) {
    throw new Error("CERTIFICATE_ARN environment variable is required");
  }

  return {
    account: env.AWS_ACCOUNT_ID,
    region: env.AWS_REGION,
    bastionTestIps: env.BASTION_TEST_IPS.split(","),
    certificateArn: env.CERTIFICATE_ARN,
    domainName: env.DOMAIN_NAME,
    subDomainApi: env.SUBDOMAIN_API,
    subDomainWorker: env.SUBDOMAIN_WORKER,
    subDomainAdmin: env.SUBDOMAIN_ADMIN,
  };
}
