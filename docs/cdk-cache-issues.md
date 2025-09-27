# CDK 캐시 이슈: cdk.out 디렉토리로 인한 배포 불일치

## 문제 상황

CDK 코드를 수정했음에도 불구하고 배포 시 변경사항이 반영되지 않거나, 존재하지 않는 리소스를 참조하는 오류가 발생했습니다.

### 증상
- 코드 변경 후에도 이전 구성으로 배포됨
- 삭제한 리소스를 계속 참조하는 오류
- 새로 추가한 리소스를 찾을 수 없다는 오류
- CloudFormation 템플릿이 소스 코드와 일치하지 않음

### 에러 예시
```
Error: Resource 'OldResourceName' not found in template
Error: Stack has not been deployed yet
The stack named MyStack is in a failed state: UPDATE_ROLLBACK_COMPLETE
```

## 근본 원인

### cdk.out 디렉토리의 역할
1. **CloudFormation 템플릿 캐시**: `cdk synth` 실행 시 생성되는 템플릿 저장
2. **컨텍스트 정보 저장**: AWS 계정에서 조회한 정보 캐싱
3. **에셋 저장**: Lambda 코드, Docker 이미지 등의 빌드 결과물

### 캐시 불일치 발생 원인
1. **부분적인 synth 실행**: 특정 스택만 synth하여 전체 구조 불일치
2. **Git 브랜치 전환**: 브랜치 변경 후 캐시 미갱신
3. **중단된 배포**: 배포 중단으로 인한 부분 캐시 상태
4. **수동 템플릿 수정**: cdk.out 내 파일 직접 편집

## 해결 방법

### 즉시 해결
```bash
# cdk.out 디렉토리 완전 삭제
rm -rf cdk.out

# 컨텍스트 캐시도 함께 삭제 (필요시)
rm -rf cdk.context.json

# 새로운 템플릿 생성
npm run build
cdk synth

# 배포 재시도
cdk deploy
```

### 단계별 접근
```bash
# 1. 현재 상태 확인
ls -la cdk.out/
cat cdk.out/manifest.json

# 2. 캐시 삭제
rm -rf cdk.out

# 3. TypeScript 빌드
npm run build

# 4. 새 템플릿 생성
cdk synth --all

# 5. 변경사항 확인
cdk diff

# 6. 배포
cdk deploy --all
```

## 예방 방법

### 1. 배포 전 루틴 확립
```bash
# 배포 스크립트 예시
#!/bin/bash
echo "Cleaning cache..."
rm -rf cdk.out

echo "Building TypeScript..."
npm run build

echo "Synthesizing stacks..."
cdk synth --all

echo "Reviewing changes..."
cdk diff

echo "Deploying..."
cdk deploy --all --require-approval never
```

### 2. Git Hooks 활용
```bash
# .git/hooks/post-checkout
#!/bin/bash
echo "Branch changed, cleaning CDK cache..."
rm -rf cdk.out
rm -rf cdk.context.json
```

### 3. CI/CD 파이프라인 설정
```yaml
# GitHub Actions 예시
- name: Clean CDK Cache
  run: rm -rf cdk.out cdk.context.json

- name: Build and Synth
  run: |
    npm ci
    npm run build
    npx cdk synth
```

### 4. .gitignore 확인
```gitignore
# CDK 관련 캐시 반드시 제외
cdk.out/
cdk.context.json
*.js
*.d.ts
!jest.config.js
```

## 모범 사례

### 개발 워크플로우
1. **브랜치 전환 시**: 항상 `rm -rf cdk.out` 실행
2. **주요 변경 후**: 전체 스택 `cdk synth --all`
3. **배포 전**: `cdk diff`로 예상 변경사항 확인
4. **문제 발생 시**: 캐시 삭제 후 재시도

### 팀 협업
1. **캐시 공유 금지**: cdk.out을 절대 커밋하지 않음
2. **문서화**: README에 캐시 관리 방법 명시
3. **자동화**: 배포 스크립트에 캐시 정리 포함

## 디버깅 팁

### 캐시 상태 확인
```bash
# 생성된 템플릿 확인
cat cdk.out/MyStack.template.json | jq .

# 매니페스트 확인
cat cdk.out/manifest.json

# 컨텍스트 확인
cat cdk.context.json
```

### 강제 재생성
```bash
# 모든 캐시 삭제 및 재생성
rm -rf cdk.out node_modules dist
npm install
npm run build
cdk synth --all
```

## 참고 자료

- [CDK Troubleshooting Guide](https://docs.aws.amazon.com/cdk/v2/guide/troubleshooting.html)
- [CDK Context](https://docs.aws.amazon.com/cdk/v2/guide/context.html)
- [CDK Synthesis](https://docs.aws.amazon.com/cdk/v2/guide/apps.html#apps_synthesize)