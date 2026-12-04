'use strict';

// The product tour video. The "Watch tour" item in the left menu asks for it with $rootScope.openTour(); this component
// owns the pop-up so it works on every page. The video element exists only while the pop-up is open, so nothing is
// downloaded until someone asks for it.
angular.module('quoteManagement')
  .component('qmTour', {
    template: [
      '<div class="recovery-dialog-backdrop" ng-if="$ctrl.tour.open" ng-click="$ctrl.close()">',
      '  <section id="tour-dialog" class="recovery-dialog qm-tour-dialog" role="dialog" aria-modal="true" aria-labelledby="tour-title"',
      '           ng-click="$event.stopPropagation()" ng-keydown="$ctrl.keydown($event)">',
      '    <div class="qm-dialog-head">',
      '      <i class="bi bi-play-circle-fill" aria-hidden="true"></i>',
      '      <div>',
      '        <h2 id="tour-title">Quote Management tour</h2>',
      '        <p class="small text-muted mb-0">About two and a half minutes: signing in, Home, opening a quote, Mark completed, every tab, Search and Support tickets.</p>',
      '      </div>',
      '    </div>',
      '    <div class="qm-dialog-body">',
      '      <!-- Addresses are bound, not written out: a video or image in plain template text starts downloading as soon as the page is compiled. -->',
      '      <video id="tour-video" class="qm-tour-video" controls playsinline preload="metadata" ng-attr-poster="{{$ctrl.files.poster}}"',
      '             aria-label="Quote Management tour video">',
      '        <source ng-attr-src="{{$ctrl.files.mp4}}" type="video/mp4">',
      '        <source ng-attr-src="{{$ctrl.files.webm}}" type="video/webm">',
      '        Your browser cannot play this video.',
      '      </video>',
      '      <div class="qm-tour-chapters" role="group" aria-label="Jump to a part of the tour">',
      '        <button type="button" class="qm-recent-chip" ng-repeat="chapter in $ctrl.chapters track by chapter.label" ng-click="$ctrl.seek(chapter.time)">{{chapter.label}}</button>',
      '      </div>',
      '    </div>',
      '    <div class="qm-dialog-foot">',
      '      <button type="button" id="tour-close" class="btn btn-primary" ng-click="$ctrl.close()">Close</button>',
      '    </div>',
      '  </section>',
      '</div>'
    ].join('\n'),
    controller: ['$rootScope', '$timeout', '$scope', function($rootScope, $timeout, $scope) {
      var ctrl = this;
      var returnFocus = null;
      ctrl.tour = { open: false };
      ctrl.files = { poster: 'assets/media/quote-management-tour.jpg', mp4: 'assets/media/quote-management-tour.mp4', webm: 'assets/media/quote-management-tour.webm' };
      // Chapter start times in seconds, matching the recorded tour (src/assets/media/quote-management-tour.mp4 and .webm).
      ctrl.chapters = [
        { label: 'Sign in', time: 0 }, { label: 'Home', time: 10.1 }, { label: 'Filters', time: 21.8 }, { label: 'Open a quote', time: 34.5 },
        { label: 'Journey and errors', time: 48.6 }, { label: 'Mark completed', time: 63.9 }, { label: 'Tabs', time: 75.8 },
        { label: 'Search', time: 108.3 }, { label: 'Support tickets', time: 123.9 }
      ];
      ctrl.open = function() {
        returnFocus = document.activeElement;
        ctrl.tour.open = true;
        $timeout(function() {
          var close = document.getElementById('tour-close');
          if (close) close.focus();
        });
      };
      ctrl.close = function() {
        var video = document.getElementById('tour-video');
        if (video && video.pause) video.pause();
        ctrl.tour.open = false;
        $timeout(function() {
          // The menu item may be inside a drawer that has closed since; then the menu button is the nearest place to land.
          if (returnFocus && document.documentElement.contains(returnFocus)) returnFocus.focus();
          if (document.activeElement === document.body || !document.activeElement) {
            var toggle = document.querySelector('.qm-menu-toggle');
            if (toggle && toggle.offsetParent !== null) toggle.focus();
          }
        });
      };
      ctrl.seek = function(time) {
        var video = document.getElementById('tour-video');
        if (!video) return;
        video.currentTime = time;
        var started = video.play && video.play();
        if (started && started.catch) started.catch(function() { /* the viewer can press play */ });
      };
      ctrl.keydown = function(event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          ctrl.close();
        } else if (event.key === 'Tab') {
          var dialog = document.getElementById('tour-dialog');
          var elements = dialog && dialog.querySelectorAll('button:not([disabled]), video[controls]');
          if (!elements || !elements.length) return;
          var first = elements[0], last = elements[elements.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      };
      var stop = $rootScope.$on('qm:open-tour', ctrl.open);
      $scope.$on('$destroy', stop);
    }]
  });
