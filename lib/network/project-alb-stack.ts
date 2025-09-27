import { Stack, StackProps, CfnOutput, Duration } from "aws-cdk-lib";
import {
  aws_ec2 as ec2,
  aws_elasticloadbalancingv2 as elbv2,
  aws_certificatemanager as acm,
} from "aws-cdk-lib";
import { Construct } from "constructs";
import { CoreImports } from "../common/core-imports";

interface ProjectAlbStackProps extends StackProps {
  project: string;
  coreImports: CoreImports;
  certificateArn: string; // Required: 기존 인증서 ARN 필수
  domainName: string;
  subDomainApi: string;
  subDomainWorker: string;
  subDomainAdmin: string;
}

export class ProjectAlbStack extends Stack {
  public readonly applicationLoadBalancer: elbv2.ApplicationLoadBalancer;
  public readonly httpsListener: elbv2.ApplicationListener;
  public readonly apiTargetGroup: elbv2.ApplicationTargetGroup;
  public readonly workerTargetGroup: elbv2.ApplicationTargetGroup;
  public readonly adminTargetGroup: elbv2.ApplicationTargetGroup;
  public readonly certificate: acm.ICertificate;

  constructor(scope: Construct, id: string, props: ProjectAlbStackProps) {
    super(scope, id, props);

    const { project, coreImports, certificateArn, domainName, subDomainApi, subDomainWorker, subDomainAdmin } = props;

    // Import Core Infrastructure
    // #########################################################
    const vpc = coreImports.getVpc(this);
    const albSecurityGroup = coreImports.getAlbSecurityGroup(this);
    const publicSubnets = coreImports.getPublicSubnets(this);
    // #########################################################

    // Certificate Import - 기존 인증서 사용
    // #########################################################
    this.certificate = acm.Certificate.fromCertificateArn(
      this,
      "ImportedCertificate",
      certificateArn
    );
    // #########################################################

    // Application Load Balancer 생성
    // #########################################################
    this.applicationLoadBalancer = new elbv2.ApplicationLoadBalancer(this, "ProjectAlb", {
      vpc: vpc,
      internetFacing: true,
      securityGroup: albSecurityGroup,
      vpcSubnets: {
        subnets: publicSubnets,
      },
      loadBalancerName: `${project}-alb`,
    });
    // #########################################################

    // HTTP 리스너 (HTTPS로 리다이렉트)
    // #########################################################
    this.applicationLoadBalancer.addListener("HttpListener", {
      port: 80,
      protocol: elbv2.ApplicationProtocol.HTTP,
      defaultAction: elbv2.ListenerAction.redirect({
        protocol: elbv2.ApplicationProtocol.HTTPS,
        port: "443",
        host: "#{host}",
        path: "/#{path}",
        query: "#{query}",
        permanent: true,
      }),
    });
    // #########################################################

    // HTTPS 리스너 (ACM 인증서 사용)
    // #########################################################
    this.httpsListener = this.applicationLoadBalancer.addListener("HttpsListener", {
      port: 443,
      protocol: elbv2.ApplicationProtocol.HTTPS,
      certificates: [this.certificate],
      defaultAction: elbv2.ListenerAction.fixedResponse(404, {
        contentType: "text/plain",
        messageBody: `Not Found - ${project} ALB`,
      }),
    });
    // #########################################################

    // API Target Group 생성
    // #########################################################
    this.apiTargetGroup = new elbv2.ApplicationTargetGroup(this, "ApiTargetGroup", {
      vpc: vpc,
      port: 3000,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      targetGroupName: `${project}-api-tg`,
      healthCheck: {
        path: "/health",
        protocol: elbv2.Protocol.HTTP,
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
      deregistrationDelay: Duration.seconds(30),
    });
    // #########################################################

    // Worker Target Group 생성
    // #########################################################
    this.workerTargetGroup = new elbv2.ApplicationTargetGroup(this, "WorkerTargetGroup", {
      vpc: vpc,
      port: 3011,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      targetGroupName: `${project}-worker-tg`,
      healthCheck: {
        path: "/health",
        protocol: elbv2.Protocol.HTTP,
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
      deregistrationDelay: Duration.seconds(30),
    });
    // #########################################################

    // Admin Target Group 생성
    // #########################################################
    this.adminTargetGroup = new elbv2.ApplicationTargetGroup(this, "AdminTargetGroup", {
      vpc: vpc,
      port: 3001,
      protocol: elbv2.ApplicationProtocol.HTTP,
      targetType: elbv2.TargetType.IP,
      targetGroupName: `${project}-admin-tg`,
      healthCheck: {
        path: "/health",
        protocol: elbv2.Protocol.HTTP,
        interval: Duration.seconds(30),
        timeout: Duration.seconds(5),
        healthyThresholdCount: 2,
        unhealthyThresholdCount: 3,
      },
      deregistrationDelay: Duration.seconds(30),
    });
    // #########################################################

    // 서브도메인 매핑 (리스너 규칙)
    // #########################################################
    // API
    this.httpsListener.addAction(`${project}-api-rule`, {
      action: elbv2.ListenerAction.forward([this.apiTargetGroup]),
      conditions: [
        elbv2.ListenerCondition.hostHeaders([
          `${subDomainApi}.${domainName}`,
        ]),
      ],
      priority: 100,
    });

    // Worker
    this.httpsListener.addAction(`${project}-worker-rule`, {
      action: elbv2.ListenerAction.forward([this.workerTargetGroup]),
      conditions: [
        elbv2.ListenerCondition.hostHeaders([
          `${subDomainWorker}.${domainName}`,
        ]),
      ],
      priority: 200,
    });

    // Admin
    this.httpsListener.addAction(`${project}-admin-rule`, {
      action: elbv2.ListenerAction.forward([this.adminTargetGroup]),
      conditions: [
        elbv2.ListenerCondition.hostHeaders([
          `${subDomainAdmin}.${domainName}`,
        ]),
      ],
      priority: 300,
    });
    // #########################################################

    // Outputs
    // #########################################################
    new CfnOutput(this, "LoadBalancerDnsName", {
      value: this.applicationLoadBalancer.loadBalancerDnsName,
      description: "Application Load Balancer DNS Name",
      exportName: "ProjectAlbDnsName",
    });
    new CfnOutput(this, "LoadBalancerArn", {
      value: this.applicationLoadBalancer.loadBalancerArn,
      description: "Application Load Balancer ARN",
      exportName: "ProjectAlbArn",
    });
    new CfnOutput(this, "ApiTargetGroupArn", {
      value: this.apiTargetGroup.targetGroupArn,
      description: "API Target Group ARN",
      exportName: "ProjectApiTargetGroupArn",
    });
    new CfnOutput(this, "WorkerTargetGroupArn", {
      value: this.workerTargetGroup.targetGroupArn,
      description: "Worker Target Group ARN",
      exportName: "ProjectWorkerTargetGroupArn",
    });
    new CfnOutput(this, "AdminTargetGroupArn", {
      value: this.adminTargetGroup.targetGroupArn,
      description: "Admin Target Group ARN",
      exportName: "ProjectAdminTargetGroupArn",
    });
    // 배포 및 DNS 설정 가이드
    new CfnOutput(this, "DeploymentGuide", {
      value: `=== ALB 배포 완료 - 수동 DNS 설정 필요 ===

1. 사용 중인 인증서:
   ${certificateArn}

2. ALB Endpoint:
   ${this.applicationLoadBalancer.loadBalancerDnsName}

3. DNS 레코드 수동 설정 필요:
   도메인 제공업체 (CloudFlare, 가비아, Route53 등)에서 직접 설정

   [CNAME 레코드]
   - ${subDomainApi}.${domainName} → ${this.applicationLoadBalancer.loadBalancerDnsName}
   - ${subDomainWorker}.${domainName} → ${this.applicationLoadBalancer.loadBalancerDnsName}
   - ${subDomainAdmin}.${domainName} → ${this.applicationLoadBalancer.loadBalancerDnsName}

4. 접속 가능 URL (설정 완료 후):
   - https://${subDomainApi}.${domainName}
   - https://${subDomainWorker}.${domainName}
   - https://${subDomainAdmin}.${domainName}

5. CloudFlare 사용 시 추가 설정:
   - SSL/TLS → 암호화 모드: Full (strict)
   - DNS 레코드의 Proxy 상태: DNS only (회색 구름)`,
      description: "ALB 배포 및 DNS 설정 가이드",
    });
    // #########################################################
  }
}