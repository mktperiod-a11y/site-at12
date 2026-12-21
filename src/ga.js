// 방문 통계(Google Analytics 4). 운영 주소에서만 보낸다. 무엇을 모으는지는 /privacy/ 에 밝힌다.
// 이벤트: go_service(업체 홈페이지 버튼), select_service(업체 상세로 이동), select_tab(순위 페이지로 이동),
// view_area(첫 화면 구역이 1초 이상 보임)
(function () {
  var me = document.currentScript;
  var id = me && me.getAttribute('data-id'), host = me && me.getAttribute('data-host');
  if (!id || !host || location.hostname !== host) return;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('js', new Date());
  gtag('config', id);
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
  document.head.appendChild(s);

  // 같은 페이지 안에서 #위치만 바뀔 때는 페이지 조회로 세지 않는다
  var at = location.pathname + location.search;
  window.addEventListener('popstate', function (e) {
    var now = location.pathname + location.search;
    if (now === at) e.stopImmediatePropagation();
    at = now;
  }, true);

  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[data-go],a[data-sel],a[data-tab]') : null;
    if (!a) return;
    var p = { placement: a.getAttribute('data-pl') };
    if (a.hasAttribute('data-tab')) {
      p.tab = a.getAttribute('data-tab');
      gtag('event', 'select_tab', p);
      return;
    }
    if (a.hasAttribute('data-go')) {
      p.service = a.getAttribute('data-go');
      p.link_type = a.getAttribute('data-lt');
      if (a.hasAttribute('data-rank')) p.rank = Number(a.getAttribute('data-rank'));
      gtag('event', 'go_service', p);
    } else {
      p.service = a.getAttribute('data-sel');
      p.row = Number(a.getAttribute('data-row'));
      gtag('event', 'select_service', p);
    }
  });

  if (!('IntersectionObserver' in window)) return;
  var timers = {};
  var io = new IntersectionObserver(function (list) {
    list.forEach(function (x) {
      var area = x.target.getAttribute('data-area');
      if (x.isIntersecting) {
        if (!timers[area]) timers[area] = setTimeout(function () {
          io.unobserve(x.target);
          gtag('event', 'view_area', { area: area, via: 'scroll' });
        }, 1000);
      } else { clearTimeout(timers[area]); timers[area] = 0; }
    });
  }, { threshold: 0.25 });
  var areas = document.querySelectorAll('[data-area]');
  for (var i = 0; i < areas.length; i++) io.observe(areas[i]);
})();
