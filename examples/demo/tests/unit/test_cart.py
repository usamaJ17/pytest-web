import pytest
from shop import Cart


class TestCart:
    def test_new_cart_is_empty(self):
        cart = Cart()
        assert cart.count == 0
        assert cart.total() == 0

    @pytest.mark.smoke
    def test_add_item(self):
        cart = Cart()
        cart.add("mug")
        assert cart.items == {"mug": 1}

    def test_adding_same_item_merges_quantity(self):
        cart = Cart()
        cart.add("mug", 2)
        cart.add("mug", 3)
        assert cart.items == {"mug": 5}

    def test_remove_item(self):
        cart = Cart()
        cart.add("hoodie")
        cart.remove("hoodie")
        assert cart.count == 0

    def test_total(self):
        cart = Cart()
        cart.add("tshirt", 2)
        cart.add("sticker", 4)
        assert cart.total() == 48.98

    def test_rejects_zero_quantity(self):
        with pytest.raises(ValueError, match="positive"):
            Cart().add("mug", 0)
