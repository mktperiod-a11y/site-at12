// 앱 평점 순위 전용: 휴대폰으로 들어오면 그 기기의 스토어 버튼 하나만 "앱 받기"로 보여 주고,
// PC에서는 스토어 버튼을 감춰 홈페이지 버튼만 남긴다.
// 스크립트가 꺼진 환경에서는 아이폰·안드로이드 버튼이 그대로 둘 다 보인다.
// 방문자 정보를 저장하거나 어디로도 보내지 않는다.
(function () {
  var ua = navigator.userAgent || '';
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var mine = ios ? 'ios' : /Android/.test(ua) ? 'android' : '';
  var links = document.querySelectorAll('a[data-store]');
  for (var i = 0; i < links.length; i++) {
    var a = links[i];
    if (a.getAttribute('data-store') !== mine) { a.hidden = true; continue; }
    a.firstChild.nodeValue = '앱 받기';
    a.classList.add('go');
    a.parentNode.classList.add('picked');
  }
})();
