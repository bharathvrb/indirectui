'use strict';

// qm-portal moves its element to the end of <body> while it exists. A pop-up inside a card that clips its overflow,
// or inside an element with a transform, would otherwise be cut off or placed relative to that element. The scope and
// its bindings stay as they were; removing the element (an ng-if turning false) removes it from wherever it now is.
angular.module('quoteManagement')
  .directive('qmPortal', ['$document', function($document) {
    return {
      restrict: 'A',
      link: function(scope, element) {
        var node = element[0];
        $document[0].body.appendChild(node);
        scope.$on('$destroy', function() {
          if (node.parentNode) node.parentNode.removeChild(node);
        });
      }
    };
  }]);
