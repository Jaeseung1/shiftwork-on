---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["view.html"]
---

# 교대온 앱 화면 (index.html, view.html)

Mode: operate. 주인과 가족이 오늘·내일 근무와 앞으로의 휴무를 한눈에 본다. 자기 전·일어나서, 약속 잡을 때, 가족에게 보낼 때 연다. 2026-12-07 사용자 요청: "다이어리 느낌으로 UI를 완전히 새로". 기능·문구만 유지, 화면 구성은 바꿔도 됨. 대상은 앱(index.html)과 보기 링크(view.html). 시안 A(바인더)·C(포켓 수첩)·D(일력)를 보고 B(스터디 플래너)를 고름. 글꼴은 사용자 지정: 제목 주아(Jua), 나머지 손글씨(개구 Gaegu). 싫은 것: 화려하거나 정신없음, 글자가 작거나 많음, 카드를 쌓은 AI 같은 모양.

## Direction contract
THESIS: "스터디 플래너". 근무를 공부 플래너의 24시간 타임테이블 칸에 형광펜으로 칠한다. 야근이 오늘 저녁에서 내일 아침으로 이어지는 한 근무라는 사실이 형광펜 띠 두 줄로 보인다. 색 상자에 근무를 담는 일반 근무표 앱 모양을 거부한다.
OWN-WORLD: 흰 종이와 남색 잉크, 가는 칸선. 형광펜 네 색(일근 주황, 야근 보라, 조근 하늘, 휴무는 칠하지 않고 초록 글자). 칠은 반투명, 모서리가 비뚤한 형광펜 자국. 제목·근무 이름은 주아, 나머지 글은 개구 손글씨. 오늘은 잉크 테두리 칸, 선택된 탭은 형광펜 밑줄.
STORY: 열자마자 오늘 근무 이름(형광펜 칠)·시간·남은 시간, 그 아래 타임테이블 두 줄(오늘·내일)에 근무가 칠해져 있고 "지금" 잉크 선. 내일 한 줄, 2주 칸. 근무표는 형광펜으로 칠한 달력, 날짜를 누르면 아래 창에서 형광펜 하나를 골라 바로 저장. 설정은 묶음 목록 그대로.
FIRST VIEWPORT: 위 글자 로고 "교대온"(주아)·날짜, "오늘" + 상태 칩, 근무 이름 60px 이상(주아, 형광펜 칠), 시간, 진행 막대(근무 중), 타임테이블(0~21시 눈금, 오늘·내일 두 줄, 지금 선), 내일 한 줄, 2주 칸, 아래 탭 3개.
FORM: 방향 7개 중 고른 순위 1번(스터디 플래너), 사용자 선택. seed:41bd7fd1c226d8ff (축소 모드 뽑기, 도전 후보 없음)
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
